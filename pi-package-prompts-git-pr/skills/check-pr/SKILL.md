---
name: check-pr
description: "Audit recent PR commits by author, explain intent and risks, and propose concrete fixes."
argument-hint: "<author|pr-branch|pr-url>"
disable-model-invocation: true
license: MIT
---

Explain what an author's commits in a pull request do and which critical problems remain in the final code. Change no code, and post nothing.

## Resolve the input

Input is the text after the command, or the request in the invoking message: an author, a PR branch or a PR URL.

- **URL, number or branch:** On GitHub (primary), `gh pr view <it> --json number,baseRefName,headRefOid,commits` gives the range and the authors, including co-authors, and `git fetch <remote> pull/<n>/head` fetches the code into `FETCH_HEAD` without switching branches. On GitLab (`glab mr view` / `merge-requests/<n>/head`) or Forgejo/Gitea (`tea pr` / `pull/<n>/head`), use that forge's CLI and refspec.
- **Author only:** use the current branch's PR/MR if that author has commits in it. Otherwise `gh pr list --author <login>` (or `glab mr list --author <login>` / `tea pr list`). If several match, list them and ask.
- **No PR or no access:** use the commits between merge base and branch head, and say that PR data was not available.

The PR's commit list tells who wrote what. A squash commit on the default branch does not, and author and committer can differ after a rebase. Note names you cannot match to a person instead of guessing.

## Judge the final code

Read each relevant commit for its intent, then check every suspected defect against the combined diff `<base>...<head>`. A later commit may have fixed it. Such a defect is history, not a finding.

A critical finding needs the caller or input that reaches it, the expected result, what the code does instead, and a file with line. Say if you ran it or only read it. A missing test is a gap, not a defect. "No critical findings" is a valid result.

## Answer

Start with one sentence: the PR, the reviewed head commit, the author, and the verdict. Then:

- `## Commit Walkthrough`: one line per commit with SHA and changed behavior. For a long series, group commits by behavior.
- `## Critical Findings`: worst first, with the evidence above and the commit that introduced it. Put gaps and unconfirmed suspicions in a separate list below.
- `## Suggested Fixes`: for each critical finding, the specific change and the check that would prove it.
