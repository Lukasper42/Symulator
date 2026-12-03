# Adversarial Physics Audit — Automation G2

**Date:** 2026-12-03  
**Ausgangs-HEAD:** `b78a9eb89180e853a725d14f7553a83931fee6e5` (branch `feat/phase-1-deterministic-kernel`)  
**Base:** `master` @ `12893ca8eef75056cf63b2ccb81a82dfe534f231`  
**PR #1:** open, unmerged  
**Geprüfte Module:**  
- `src/flight-dynamics/six-dof-rocket-flight.ts` (Kern 6DOF)  
- `src/flight-dynamics/stage-separation.ts`  
- `src/flight-dynamics/vertical-rocket-flight.ts`  
- `src/physics-models/rocket-engine.ts`, aerodynamic-drag/lift  
- `src/vehicle-models/` (mass-properties, exhaust-angular-momentum-flux, open-system-angular-momentum-balance, cylindrical tanks)  
- `src/numerical-integration/dormand-prince-54.ts` (indirekt)  
- Zugehörige Verification-Tests  

**Prüfer:** Grok (adversarial, independent of production functions where possible)

## Executive Summary

Die Software-Verifikation (CI, Unit-Tests) ist grün. Die physikalische Verifikation der klassischen Teilmodelle (Punktmasse-Schwerkraft, idealer Schub, Drag/Lift-Projektion, Impuls-erhaltende Stufentrennung, torque-free Quaternion) ist weitgehend korrekt und durch unabhängige Oracles gestützt.

**Zentraler Befund (P1):** Der produktive 6DOF-Kernel verwendet eine konstante Trägheitsmatrix und die klassische Euler-Gleichung. Die projektintern bereits implementierten und getesteten Open-System-Primitive (zeitabhängige Masse/Trägheit, Exhaust-Angular-Momentum-Flux, vollständige Bilanz) sind **nicht** in den Flugdynamik-Solver gekoppelt. Dadurch fehlen für drehende Fahrzeuge mit signifikanten Massestrom und/oder Düsenoffset die Terme \(\dot{\mathbf{I}}\boldsymbol{\omega}\) und der vollständige Abgas-Drehimpulsfluss. Dies ist eine wesentliche Modellannahme ohne Nachweis der Vernachlässigbarkeit für den beabsichtigten Einsatzbereich.

Keine P0-Fehler (keine Datenverlust, keine fundamentale Vorzeichen-/Dimensionsfehler in den implementierten Gleichungen) gefunden. Numerische Qualität des DP54 ist für die nicht-steifen Referenzfälle angemessen; Determinismus durch explizite Versionierung und Checkpoint-Binding gegeben.

## Gefundene Probleme

### P1-1: Unvollständige variable-Masse-Drehimpulsbilanz im 6DOF-Kernel
**Schweregrad:** P1  
**Module:** `six-dof-rocket-flight.ts` vs. `vehicle-models/open-system-angular-momentum-balance.ts` + `exhaust-angular-momentum-flux.ts`

**Beschreibung:**  
Der 6DOF-Solver propagiert mit  
\[\n\mathbf{I}\dot{\boldsymbol{\omega}} = \mathbf{M}_\text{ext} + \mathbf{r}_\text{nozzle}\times\mathbf{F}_\text{thrust} + \mathbf{r}_\text{aero}\times\mathbf{F}_\text{aero} - \boldsymbol{\omega}\times(\mathbf{I}\boldsymbol{\omega})\n\]  
bei **konstantem** \(\mathbf{I}\) (explizit dokumentiert als „Constant body-frame inertia tensor during this burn“).  

Die Open-System-Bilanz (korrekt implementiert und durch unabhängigen skalaren Oracle verifiziert) lautet:  
\[\n\mathbf{I}\boldsymbol{\alpha} = \mathbf{M}_\text{non-flux} - \dot{\mathbf{I}}\boldsymbol{\omega} - \dot{\mathbf{H}}_\text{int} - \boldsymbol{\omega}\times\mathbf{H} - \boldsymbol{\Phi}_\text{out}\n\]  
wobei \(\boldsymbol{\Phi}_\text{out} = \dot{m} \cdot (\mathbf{r}_\text{exit}\times\mathbf{v}_\text{exit,rel-to-CM})\) den vollständigen spezifischen Drehimpulsfluss enthält (inklusive \(\boldsymbol{\omega}\times\mathbf{r}\)-Anteil).  

Durch das Weglassen von \(\dot{\mathbf{I}}\boldsymbol{\omega}\) und des Terms \(\dot{m}\cdot\mathbf{r}\times(\boldsymbol{\omega}\times\mathbf{r})\) (Jet-Damping / Coriolis-ähnlicher Anteil des Abgases) ist die Rotationsdynamik für \(\omega\neq0\) und \(\dot{m}\neq0\) unvollständig.

**Reproduktion:**  
1. Konfiguriere ein 6DOF-Problem mit axialer Düse (Offset \(r_z\neq0\)), konstantem Spin \(\omega_z\), positivem Massestrom.  
2. Vergleiche \(\alpha\) aus dem 6DOF-Derivat mit dem Ergebnis von `evaluateRocketOpenSystemAngularMomentumBalance` bei gleichem \(\mathbf{I}\), \(\dot{\mathbf{I}}\) (aus Tankmodell), \(\mathbf{u}_\text{rel}\).  
3. Die Differenz entspricht genau den fehlenden Termen (analytisch berechenbar für zylindrischen Tank + Punktstrom).

**Auswirkung:**  
Systematische Fehler in der Winkelbeschleunigung bei Spinning-Burns (typisch Staging, TVC-Offsets, asymmetrische Propellant). Für reine Translations- oder torque-free Coast-Phasen vernachlässigbar.  

**Ursache:**  
Bewusste Approximation in Phase 4; die Primitive existieren, sind aber noch nicht an den ODE-Evaluator angebunden. CM ist ebenfalls fest (kein moving-center).

**Unabhängiger Nachweis:**  
Siehe G1-Report und den Reference-Test `tests/verification/rocket-open-system-angular-momentum-balance-reference.test.mjs`, der die vollständige Gleichung gegen einen unabhängigen nicht-diagonalen Oracle prüft. Analytischer Jet-Damping-Fall (dünne Scheibe oder Zylinder mit axialem Abgas) ist bekannt und weicht ab.

**Empfohlene Korrektur:**  
- Isolierte Kopplung eines Referenz-Evaluators, der bei jedem Derivative-Call die aktuellen Aggregate-Mass-Properties + Rates + Exhaust-Flux auswertet und die Open-System-Bilanz für \(\alpha\) verwendet.  
- Regression: bei \(\dot{m}=0\) und \(\dot{I}=0\) muss exakt die klassische Euler-Gleichung zurückkommen.  
- Dokumentation der verbleibenden Approximationen (kein Slosh, Punktstrom, keine flexible Modes).  
- Nicht in den bestehenden 6DOF-Code direkt mergen, bevor die Acceptance-Kriterien aus dem G1-Report erfüllt sind.

**Betroffene Module:** Nur der 6DOF-Solver und zukünftige Mission-Sequencer; die Primitive selbst sind korrekt.

### P2-1: Fehlende quantitative Bounds für die Approximation
**Schweregrad:** P2  
Keine a-priori Schätzung, ab welchem Massestrom/Spin/Offset der Fehler der konstanten-I-Approximation unterhalb der Solver-Toleranz fällt. Empfehlung: Parameterstudie mit den vorhandenen Tank-Modellen.

### P2-2: Ereignis- und Checkpoint-Kompatibilität bei zukünftiger I(t)
Sobald I state-abhängig wird, muss die System-Version und der Checkpoint die vollständige Mass-Property-Konfiguration binden. Derzeit ist dies durch den String-Hash abgedeckt, aber bei dynamischem I muss der Hash oder die System-ID den Propellant-State einschließen.

### P3: Dokumentation / Wartbarkeit
Die Trennung zwischen „klassischem Baseline-6DOF“ und „Open-System-Primitive“ ist im Code klar, aber die ROADMAP und README sollten explizit den Status „nicht gekoppelt“ hervorheben, um Missverständnisse bei Nutzern zu vermeiden.

## Software- vs. Physikalische Verifikation vs. Modellvalidierung

- **Software-Verifikation:** Bestanden (Typecheck, Build, Tests grün; Determinismus durch Versionierung und explizite Checkpoints).  
- **Physikalische Verifikation der implementierten Gleichungen:** Bestanden für die deklarierten Approximationen (klassische Euler + r×F, idealer Schub, etc.). Die Open-System-Primitive sind ebenfalls korrekt gegen unabhängige Oracles verifiziert.  
- **Modellvalidierung:** Nicht erfolgt und nicht beansprucht. Die konstante-I-Annahme ist eine Modellannahme, deren Gültigkeitsbereich nicht quantifiziert ist. Keine Fahrzeug-spezifische Validierung.

## CI-Status

Zum Zeitpunkt der Prüfung (HEAD `b78a9eb...`): PR-Checks pending / total_count 0 in der API-Antwort. Vorherige Pushes auf dem Branch waren erfolgreich (letzte dokumentierte: 117+ Tests bestanden). Kein Force-Push oder Merge durchgeführt.

## Fazit und nächste Schritte

Das System ist für seinen deklarierten Referenz-Baseline-Scope softwareseitig und für die klassischen Gleichungen physikalisch korrekt. Die größte verbleibende Lücke ist die fehlende Kopplung der bereits vorhandenen, korrekt implementierten Open-System-Drehimpulsbilanz in den produktiven 6DOF-Solver.

Empfehlung:  
1. Isolierten Coupling-Prototyp + Jet-Damping-Reference-Test erstellen (separater Branch).  
2. Quantitative Fehlerabschätzung der aktuellen Approximation.  
3. Erst danach Integration in den Kernel.

Master bleibt unangetastet. PR #1 bleibt offen.
