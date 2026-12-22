# Check a claim against studies

Use this for claims about effects that studies can test. The classifier in [RUNNER.md](RUNNER.md) makes the last step repeatable. The quality of the answer comes from the search and appraisal before it.

## 1. Fix the claim

Write at most five claims that a study could contradict. Name population, dose or exposure, outcome and comparison. "Coffee is healthy" cannot be tested. "100 to 300 mg caffeine improves sustained attention in rested adults compared with placebo" can.

## 2. Search both ways

Look for systematic reviews and meta-analyses first, then for large or preregistered trials after them. Search for null results, criticism and retractions with the same effort as for support. Follow every secondary claim back to the original paper. Collect at least two peer-reviewed sources per claim if they exist. The classifier keeps five, the highest tier and newest first, so choose the most relevant ones yourself.

A paper counts once, also when you find it at the journal, on PubMed and as a preprint. Several papers from one trial share their data, and a review already contains its trials. Say so instead of counting them as independent agreement.

## 3. Appraise each study

Open the paper, or say that you saw only the abstract. Record design, sample size, population, effect size with interval, funding and the main weakness. Then decide `supports_claim`:

- `true` only if the result supports this claim, for this population and outcome.
- `false` if it contradicts it. An adequately large null result contradicts a claim of an effect.
- Leave a study out of the file if it does not decide the question, and mention it in the answer. An underpowered null result belongs here.

Statistical significance is not importance. Report how large the effect is.

## 4. Classify

`claims.json`:

```json
[
  {
    "claim_text": "100 to 300 mg caffeine improves sustained attention in rested adults",
    "evidence_required": "Randomized trials or meta-analyses against placebo",
    "confidence_target": 0.7
  }
]
```

`evidence.json`. Claims are numbered `C001`, `C002` in the order of the first file:

```json
[
  {
    "claim_id": "C001",
    "sources": [
      {
        "title": "Exact paper title",
        "authors": "First author et al.",
        "year": 2020,
        "tier": "peer_reviewed",
        "url": "https://example.org/paper",
        "citation": "Authors, \"Title\", Journal, Year. URL",
        "supports_claim": true,
        "relevance_note": "Randomized trial, n=120, small effect on reaction time",
        "retrieved_at": "2026-02-26T10:00:00+00:00"
      }
    ]
  }
]
```

`tier` is `peer_reviewed`, `preprint`, `community` or `social`. A source without `supports_claim`, with an unknown tier or for an unknown claim is rejected. Do not add forum posts from a mixed investigation, because they would change the agreement ratio.

| Verdict | Rule |
|---|---|
| Supported | At least 2 peer-reviewed sources and agreement of at least 0.8 |
| Partially supported | At least 1 peer-reviewed source and agreement of at least 0.5. Without peer-reviewed sources this is the best possible verdict. |
| Contradicted | At least 1 contradicting source and agreement below 0.3 |
| Insufficient evidence | Everything else, including no sources |

## 5. Answer

The verdict counts labels. It is not a probability and does not weigh a large trial against a small one. If your appraisal disagrees with it, say so and explain why. State the answer, the size of the effect, whom it applies to, the strongest contrary evidence, and what you could not open.
