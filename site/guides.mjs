export const guides = [
  {
    id: 'pi-in-a-browser', pkg: 'pi-package-webui', title: 'Use Pi in a browser',
    intro: 'Open your project beside a streaming conversation and check an answer against the files on disk.',
    caution: 'Keep the default local address (127.0.0.1). Anyone with access can use your agent’s permissions, including file access and shell commands.',
    steps: [
      'Configure your model and credentials in Pi. Install Pi Web UI from your shell and restart Pi.',
      'Enter /webui-start in Pi. If the browser stays closed, run /webui-status and open the local address it prints.',
      'Select Open workspace and pick a project that has a README. Confirm the folder and model in the footer.',
      'Ask “Read README.md. Which command should I run first, and how can I check that it worked? Do not run it.” Compare the answer with README.md under Inspector → Project → Files.',
    ],
  },
  {
    id: 'save-a-fix', pkg: 'pi-package-learnings', title: 'Give Pi a memory for fixes',
    intro: 'Keep a searchable record of a verified fix so you can find it the next time the same problem appears.',
    caution: 'Choose a private directory. Leave credentials, personal information and private customer data out of notes.',
    steps: [
      'Install Learnings and restart Pi. Run /learnings-setup --dir ~/LEARNINGS --no-timer and check the directory before saving with Ctrl+S.',
      'After verifying a fix, ask Pi to save the symptom, what failed, what worked and how you checked the result.',
      'Start another session and run /skill:ret-learnings with the symptom. Read the source note and check that its assumptions still apply before reusing it.',
    ],
  },
  {
    id: 'search-the-web', pkg: 'pi-extension-brave-search', title: 'Search the web from Pi',
    intro: 'Look up current documentation and ask for the links behind an answer.',
    caution: 'You need a Brave Search API key. Searches go to Brave and can incur charges. Keys are saved in plain text. Keep .env files out of version control.',
    steps: [
      'Install Brave Search and restart Pi. Run /brave-search-setup and enter the key in the setup prompt.',
      'Run /brave-search-status to check the connection settings.',
      'Ask “Use Brave Search to find the official Node.js release notes. Give me the three most relevant links.” Open a result to confirm the version and date.',
    ],
  },
  {
    id: 'edit-word-documents', pkg: 'pi-extension-docx', title: 'Edit Word documents with Pi',
    intro: 'Check a proposed change, compare the result and save a separate copy of a Word document.',
    caution: 'Editing requires Node.js 24+ and the .NET 8 document engine. For page previews, set up a local renderer. Work on a copy and protect the preview files.',
    steps: [
      'Check the DOCX requirements, install the package and restart Pi. Run /docx-doctor to confirm your local dependencies.',
      'Ask “Inspect report.docx. Preview replacing Draft with Reviewed, and show me the differences without saving.”',
      'Review the changed text and rendered layout. Ask Pi to validate the change and save report-reviewed.docx, leaving the original intact.',
    ],
  },
];
