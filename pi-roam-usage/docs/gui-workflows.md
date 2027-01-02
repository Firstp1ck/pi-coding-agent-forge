# GUI workflows: Usage

## Workflows found

- Open **Usage** from the Coding sidebar and choose a time range: the total, the sessions and the chart are of that range.
- Choose **Past 24h** and compare the total with **Breakdown** by **Hour**: nothing used in the last 24 hours is missing, and each row holds only what was used in the hour it names.
- Choose another time range while the numbers of the last one show: they make way until the new ones are there.
- Move the pointer over the chart, then switch **Breakdown** to **Day**: both say the same for a day.
- On a phone, choose **Tokens** and scroll to **Breakdown**: each model's cost stands beside its name.
- Choose one program under **Providers**, then another time range: the page shows that program alone, or that it used nothing.
- Press Ctrl+K, choose **Open usage** and press Escape: the page opens from the keyboard and closes to where you were.
- Choose **Cost** and tap or point at the info button: the page explains what the API estimate is.
- Choose **Limits**, press **Show limits** for a subscription and later **Stop**: its limits show only in between.
- Choose **Limits** after a failed request and leave the page open: the last numbers stay, and the page asks again when the next try is due.
- Press **Stop** or **Show limits** while the page reads other limits: it takes effect at once, and a late answer changes nothing.
- Choose **All environments** after one machine: the numbers make way until every machine has answered, then show their sum.
- Choose **All environments** and press **Try again** beside a machine that failed: the page keeps naming it until its numbers are added.
- Use an agent, then press **Refresh**: the new usage is added once.
- Open **Cost** without a price list, then **Tokens**: the page says why costs are missing, and the tokens are complete.
- Press the Usage icon in Thread Sidebar's foot, then Escape: the page opens over the session and closes back to it.
- As a guest of one session, press Ctrl+K and choose **Open usage**: the page is not available and shows no numbers.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Open Usage and choose a time range | PASS |
| Read the past 24 hours | FIXED |
| Change the range while numbers show | FIXED |
| Compare the chart with the breakdown by day | PASS |
| Read the breakdown by model on a phone | FIXED |
| Show one program alone | PASS |
| Open and close from the keyboard | PASS |
| Read what the API estimate means | FIXED |
| Show and stop a subscription's limits | PASS |
| Recover from a failed limits request | FIXED |
| Stop or show limits during a slow read | FIXED |
| Add up all environments | FIXED |
| Try a failed machine again | FIXED |
| Refresh after new usage | PASS |
| Read usage without a price list | PASS |
| Open from Thread Sidebar | PASS |
| Open as a guest of one session | PASS |

## Potential workflows

None yet.
