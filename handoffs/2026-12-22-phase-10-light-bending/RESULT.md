---
status: complete
---
# Phase 10 light bending — Result

## Done
Implemented `app/src/graph/bend.ts` and its independent RK4 test suite `app/src/graph/bend.test.ts` (table sizes `512 × 256` for both `swept` and `radius`, and `512` for `turn`, all `Float32Array`, deterministic, no new dependencies, pure table lookups after `buildBend`).

### Axis formulas (plain maths)
Let $e_c = \frac{4}{27}$, $N_e = 512$, $N_u = 256$, $N_\phi = 256$, and texel-centre alignment $T_N(t) = \frac{0.5 + (N - 1)\,t}{N}$ so that $t = 0$ and $t = 1$ hit texel centres $0$ and $N - 1$ without half-texel edge clamping.

1. **`eAxis(e)`** (constants $w = 0.45$, $\varepsilon = 10^{-6}$, $L = \ln(1 + 1/\varepsilon)$):
   $$s = \sqrt{\frac{\max(e, 0)}{e_c}}, \qquad r = \min\!\left(s,\; \frac{1}{\max(s, 10^{-30})}\right) \in [0, 1], \qquad \sigma = \operatorname{sign}\!\left(\frac{\max(e, 0)}{e_c} - 1\right)$$
   $$d(r) = (1 - w)(1 - r) + w\,\frac{\ln\!\left(1 + \frac{1 - r}{\varepsilon}\right)}{L}, \qquad \text{eAxis}(e) = T_{N_e}\!\left(\operatorname{clamp}_{[0,1]}\!\left(\frac{1}{2} + \frac{1}{2}\sigma\,d(r)\right)\right)$$
   - Linear in $\sqrt{e}$ near $e = 0$ (where $\text{Turn}(e) = \frac{\pi}{2} + \sqrt{e} + O(e)$ and $U(e,\phi) = \sqrt{e}\sin\phi + O(e)$ are linear) and in $1/\sqrt{e}$ near $e = \infty$, logarithmic in $|e - e_c|$ on both sides of $e_c$, and symmetric around $0.5$.

2. **`uAxis(e, u)`** (constants $k = \frac{2}{3\sqrt{3}}$, $s_u = 0.75$):
   First compute the turning point $u_{\max}(e) \in [0, \frac{2}{3}]$ using only `+ - * / sqrt min max`:
   $$\eta = \operatorname{clamp}_{[0,1]}\!\left(\frac{e}{e_c}\right), \qquad u^{(0)} = (1 - \eta)\,k\sqrt{\eta} + \eta\!\left(\frac{2}{3} - k\sqrt{1 - \eta}\right)$$
   followed by 3 safeguarded Newton steps on $f(u) = u^2(u - 1) + \eta e_c$:
   $$u^{(m+1)} = u^{(m)} - \operatorname{clamp}_{[-h,\,h]}\!\left(\frac{f(u^{(m)})}{\min\!\left(u^{(m)}(3u^{(m)} - 2),\; -10^{-12}\right)}\right), \qquad h = \frac{1}{4}\min\!\left(u^{(m)},\; \frac{2}{3} - u^{(m)}\right)$$
   Then with $u_+ = \max(0, u)$:
   $$t_u = s_u\!\left(1 - \sqrt{\max\!\left(0,\; 1 - \frac{u_+}{\max(u_{\max}, 10^{-30})}\right)}\right) + (1 - s_u)\sqrt{\max(0,\; 3u_+ - 2)}$$
   $$\text{uAxis}(e, u) = T_{N_u}\!\left(\operatorname{clamp}_{[0,1]}(t_u)\right)$$
   - Maps $[0, u_2(e)]$ to $[0, 0.75]$ with a square root at the turning point (removing $d\Phi/du = \infty$), matches continuously across $e = e_c$ where $u_2(e) \to \frac{2}{3}$, and maps $[\frac{2}{3}, 1]$ to $[0.75, 1]$ for plunging rays ($e > e_c$). Below $e_c$, rows above $0.75$ store the odd reflection $2\,\text{Turn}(e) - \Phi$ so interpolation right at $t_u = 0.75$ hits $\text{Turn}(e)$ cleanly.

3. **`phiAxis(phi)`** (constants $\Phi_{\max} = 4\pi$, $a = 0.04$, $c = 0.4$, $D = \ln(1 + \Phi_{\max}/a) + c\,\Phi_{\max}$):
   $$p = \operatorname{clamp}_{[0,\,\Phi_{\max}]}(\phi), \qquad \text{phiAxis}(\phi) = T_{N_\phi}\!\left(\frac{\ln(1 + p/a) + c\,p}{D}\right)$$
   - Reaches $4\pi > 3\pi$, with fine spacing ($\Delta\phi \approx 0.0015$ rad) at small $\phi$ for steep plunging rays and large $r$.

### Quadrature substitutions in `buildBend`
- For $e < e_c$, $u = u_2 - a\sinh^2(z)$ ($a = u_3 - u_2$, $c = u_2 - u_1$) yields $d\phi/dz = 2 / \sqrt{c - a\sinh^2(z)}$, which is $C^\infty$ and bounded within a factor of $\sqrt{3}$ uniformly as $e \to 0$ and $e \to e_c^-$.
- For $e > e_c$, $u = \frac{2}{3} + \sqrt{e - e_c}\sinh(z)$ yields $d\phi/dz = 1 / \sqrt{\operatorname{sech}^2(z) + (1 + s)\tanh^2(z)}$, bounded in $[\sqrt{3}/2, \sqrt{3}]$ uniformly for all $e > e_c$.
- Both are integrated with composite 4-point Gauss-Legendre quadrature and inverted with safeguarded Newton steps on the cumulative grid.

### Measured results
From `app/`:
- **`npx.cmd tsc --noEmit`**: exited 0 with no output.
- **`npx.cmd vitest run --configLoader native src/graph/bend.test.ts`**: 8/8 tests passed.
- **Table sizes**: `512 × 256` (`swept`), `512 × 256` (`radius`), `512` (`turn`) — half of the `512 × 512` ceiling.
- **`buildBend` time**: **72.72 ms** (budget < 150 ms, fail limit 450 ms); deterministic bit-for-bit.
- **`aim` time**: **0.00311 ms / call** (3.11 µs, measured over 6,000 calls; budget < 0.02 ms, fail limit 0.06 ms; 1,500 pages take ~4.7 ms).
- **`along` vs RK4** ($r_0 \in \{6, 12, 30, 100\}$, 40 $\delta$ values over $0..\pi$, $\psi$ up to $\min(\text{end}, 2.5\pi)$, $1.2 \le r \le 60$):
  - Outside $0.002$ rad of $\delta_c$ (7,877 points): **max relative error in $r$ = 0.335 %** (target < 1 %; worst at $r_0 = 6, \delta = 0.4320, \psi = 5.146, r_{\text{ref}} = 42.405, r_{\text{got}} = 42.263$).
  - Within $0.002$ rad of $\delta_c$ (536 points, probed at $\delta_c \pm 0.0005, \pm 0.0015$): **max relative error in $r$ = 0.102 %**.
- **Inward capture check**: 100 % agreement with $b < \sqrt{27}/2$ across $r_0 \in \{2, 6, 12, 30, 100, 500\}$ (60 $\delta$ steps each plus $\delta_c \pm 10^{-6}$).
- **Far-off bending at $b = 200$**: got `0.010075 rad` vs `2/b = 0.010000 rad`, **0.754 % difference** (target < 2 %; almost all of this is the exact second-order GR term $15\pi / (16 b^2) \approx 0.0000736$, with table error ~0.01 %).
- **Round trip** (240 cases: $r_0 \in \{8, 15, 40, 120\}$, $r_1 \in \{2, 4, 9, 30, 100\}$, 12 $\psi$ from $0.05$ to $3.1$):
  - `along(ray(aim), psi)` vs $r_1$: **max relative error = 0.010 %** (target < 1 %).
  - `aim` vs RK4-bisected $\delta$: **max error = 0.000271 rad** (target < 0.0018 rad; worst at $r_0 = 120, r_1 = 100, \psi = 0.327$).
- **Extreme geometry spot checks** ($r_0 = 1.6$ near photon sphere, $r_1 = 1.25$ inside photon sphere, $\psi = \pi$ Einstein rings, $\psi = 0$, $\delta = 0$, $\delta = \pi$): all within 0.03 % in $r$ and 0.0006 rad in $\delta$.

### What is weakest about the result
1. **Unfolded `radius` lookups near the escape cutoff**: `radius` stores the full symmetric $U(e, \phi)$ out to $2\,\text{Turn}(e)$, but reading it directly at $\phi > \text{Turn}(e)$ without folding incurs up to ~3.9 % error near the $U = 0$ kink at $\phi = 2\,\text{Turn}(e)$ where adjacent $e$ columns straddle the cutoff. `along` avoids this with one instruction — `phi = min(r.phi0 + psi, r.end - psi)` — which drops the error to 0.335 %; the shader should keep the same fold.
2. **Very steep radial angles ($e \gg 4/27$)**: on the right half of `eAxis`, texels are linear in $r_R = \sqrt{e_c / e} \to 0$ while $U(e, \phi) \propto 1/r_R$ curves sharply as $r_R \to 0$. On a denser 200-$\delta$ sweep, max error was 0.46 % at $\delta = 3.118$ rad ($r_0 = 6, r \approx 60$), and it will exceed 1 % for rays within $\sim 0.01$ rad of straight outward ($\delta \to \pi$) at large $r$.
3. **ALU cost of `uAxis`**: computing $u_2(e)$ inside `uAxis` uses 3 safeguarded Newton steps (~20 scalar ops, verified to match float64 within 0.008 texels under float32 arithmetic). Because a camera pixel only evaluates `uAxis` once per pixel (for $\phi_0 = \Phi(e, u_0)$), this is cheap, though heavier than a single algebraic formula.
4. **Winding cap**: `phiAxis` ends at $4\pi$, so rays that sweep more than $4\pi$ radians (within $\sim 10^{-5}$ rad of $\delta_c$) clamp at the top row.

## Not done
- None.

## Could not verify
- Running `npx vitest run src/graph/bend.test.ts` with Vite's default `bundle` config loader fails in this sandbox with `EPERM` on `app/node_modules/.vite-temp/` (because `app/node_modules/` is read-only here) and PowerShell's execution policy blocks `npx.ps1`. Verified instead with `npx.cmd tsc --noEmit` and `npx.cmd vitest run --configLoader native src/graph/bend.test.ts`, which uses the exact same `app/vite.config.ts` without writing into `app/node_modules/`.

## Files changed
- `app/src/graph/bend.ts`
- `app/src/graph/bend.test.ts`
- `handoffs/2026-12-22-phase-10-light-bending/RESULT.md`
