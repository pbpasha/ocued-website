# Repeated-measures Bland–Altman method

## When to use it

Use a de-identified participant/cluster key when the master chart contains more than one paired measurement per participant, such as right and left eyes. Each row must contain correctly matched values from measurement method A and method B. The key is used in the browser for grouping and is not included in the saved aggregate output.

## Model and limits of agreement

For each complete pair, calculate the difference as method A minus method B. The repeated-measures implementation uses a one-way random-intercept model for the differences:

\[
d_{ij}=\mu+b_i+e_{ij}
\]

where \(\mu\) is the overall mean difference, \(b_i\) is the participant-level random effect, and \(e_{ij}\) is the within-participant residual.

For \(N\) complete pairs across \(g\) participants, with participant cluster sizes \(n_i\), the implementation calculates:

- Within-participant mean square: \(MS_W=SS_W/(N-g)\).
- Weighted between-participant mean square: \(MS_B=\sum_i n_i(\bar d_i-\bar d)^2/(g-1)\).
- Unbalanced-cluster factor: \(k=(N-\sum_i n_i^2/N)/(g-1)\).
- Within-participant variance estimate: \(\hat\sigma_W^2=MS_W\).
- Between-participant variance estimate: \(\hat\sigma_B^2=\max(0,(MS_B-MS_W)/k)\).

The point estimates for single-pair limits of agreement are:

\[
\bar d\;\pm\;1.96\sqrt{\hat\sigma_W^2+\hat\sigma_B^2}
\]

This is a method-of-moments random-intercept implementation, not a REML mixed-effects fit. It assumes a common within-participant residual variance and conditionally independent residuals. Negative between-participant variance estimates are truncated to zero.

## Interpretation and limitations

- A patient/cluster key must be present for every complete pair, and at least two distinct participants are required.
- Repeated-measures variance components require residual degrees of freedom within clusters.
- The engine reports pair count, participant count, repeated-cluster count, within-participant SD, between-participant SD, and total agreement SD.
- Confidence intervals for bias or limits of agreement are not calculated.
- Normality of differences, proportional bias, and heteroscedasticity are not assessed automatically; inspect the difference-versus-average plot and distribution of differences.
- Small numbers of participants, strongly unbalanced cluster sizes, or unusual cluster structures can make method-of-moments estimates unstable. Obtain specialist statistical review before confirmatory or publication use.
- If there is exactly one complete pair per participant, conventional Bland–Altman limits are used.

## Study data safeguards

Do not upload direct identifiers. Use a study code generated for research records. The raw dataset remains in the private dataset bucket; only approved aggregate statistical outputs are eligible for thesis assembly. The cluster key itself is not persisted in the statistical output.
