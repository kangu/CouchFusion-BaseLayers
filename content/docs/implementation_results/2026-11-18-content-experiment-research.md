# Measuring a content experiment

## Exposure

For a test of revised signup copy, record each visitor’s assignment and the first time they reach the page slot where the copy can appear. Apply the same eligibility rule in both variants, before rendering the copy. This identifies control visitors who would have encountered the revision. A click is a poor exposure trigger because the wording itself can change who clicks. Keep the full assigned population available so the eligible subset can be checked against it. [Microsoft Research on counterfactual logging](https://www.microsoft.com/en-us/research/articles/patterns-of-trustworthy-experimentation-pre-experiment-stage/)

## Metrics

Before launch, specify what would count as success. For the signup example, one primary metric could be the fraction of eligible visitors who complete signup within seven days of first eligibility. Count each visitor once and allow the full seven days of follow-up in both arms. Use clicks to understand the path to signup, page load time as a guardrail, and the share of outcome events that can be joined to an assignment as a data-quality check. Plan for enough eligible visitors to detect the smallest improvement that would change the rollout decision. [Microsoft Research on hypothesis and power](https://www.microsoft.com/en-us/research/articles/patterns-of-trustworthy-experimentation-pre-experiment-stage/) · [Microsoft Research on metric roles](https://www.microsoft.com/en-us/research/articles/patterns-of-trustworthy-experimentation-during-experiment-stage/)

## Sample ratio mismatch

Before interpreting signup lift, compare distinct visitor counts per arm with the configured allocation using a chi-squared goodness-of-fit test. Run it on all assigned visitors and again on the eligible subset. A statistically unexpected split flags a sample ratio mismatch (SRM). If only the subset fails, inspect the eligibility rule and its logging in each arm. If assignment counts already fail, start with visitor IDs and bucketing, then trace redirects, dropped events, and joins. Defer the rollout decision until the cause is understood and the affected comparison is trustworthy. [Microsoft Research on detecting and diagnosing SRM](https://www.microsoft.com/en-us/research/articles/diagnosing-sample-ratio-mismatch-in-a-b-testing/)
