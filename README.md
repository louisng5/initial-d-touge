# 頭文字D — Mt. Akina Downhill | 240Hz Drift Simulator

A 3D Initial D Touge drifting racing game combining a **Blender (`bpy`) procedural 3D modeling pipeline** (AE86 Panda Trueno + Mt. Akina Downhill with 5 Consecutive Hairpins & Drainage Gutters) and a custom **240Hz 4-wheel Pacejka Magic Formula drifting physics engine** in TypeScript + Three.js.

## Features

- **Blender 3D Models (`.blend` sources + `.glb` exports)**
  - **Toyota Sprinter Trueno GT-Apex (AE86)** with Panda two-tone livery, *"藤原とうふ店 (自家用)"* door decal, `群馬 55 お 13-954` plate, RS Watanabe 8-spoke wheels, independent 4-wheel suspension pivots, dynamic brake lights, and animated **pop-up headlights** (including Blind Attack mode!).
  - **Mt. Akina Downhill Course** (`1,548 m`, `97.1 m` vertical drop) featuring the **5 Consecutive Hairpins**, physically recessed inside drainage gutters, Japanese W-beam guardrails, chevron signs, and sodium streetlights.
- **240Hz Realistic Drifting Physics Engine**
  - **Pacejka Magic Formula** with combined longitudinal/lateral slip (Kamm's friction circle), nonlinear vertical load sensitivity, tire temperature grip curve, and relaxation length.
  - **4-Corner Suspension & Dynamic Weight Transfer** (brake dive, trail braking, cornering roll, downhill gravity shift).
  - **AE86 Drivetrain**: Stock **4A-GE 16V (7,800 RPM)** & **Group A 20V (11,000 RPM)** toggle, 5-speed T50 gearbox (Auto/Manual), **Clutch Kick**, **2-Way Mechanical LSD**, Handbrake, and **Self-Aligning Torque (SAT)** steering assist or Raw Sim mode.
  - **Physical Gutter Hook (水溝蓋跑法)**: Dropping inside tires into active hairpin drainage gutters engages real sidewall centripetal hook forces.
  - **Fujiwara Paper Cup Physics**: 2D damped pendulum slosh simulation driven by lateral/longitudinal G-forces and jerk.
- **Live Telemetry & Audio**
  - Real-time 4-wheel Kamm friction circles, vertical load (kN), slip angles, tire temperatures, and G-force HUD.
  - Procedural Web Audio **4A-GE engine synth**, slip-driven tire screech, iconic **105 km/h chime**, exhaust backfire pops, and optional 148 BPM Eurobeat synth pulse.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` in your browser.

### Rebuild 3D Models in Blender

Requires Blender installed (`/Applications/Blender.app` or `blender` in `PATH`) and Python `Pillow`:

```bash
npm run build:models
```

Editable Blender source files are saved in `blend_sources/`.

### Run Physics Unit Tests

```bash
npm test
```

## Controls

| Key | Gamepad | Action |
| :--- | :--- | :--- |
| `W` / `↑` | `RT` | Throttle |
| `S` / `↓` | `LT` | Brake / Reverse |
| `A` / `D` | Left Stick | Steer |
| `Space` | `A` / `X` | Handbrake (E-Brake) |
| `Shift` | `B` | Clutch Kick |
| `E` / `Q` | `RB` / `LB` | Shift Up / Down (Manual) |
| `H` | `Select` | Toggle Pop-up Headlights (Blind Attack) |
| `C` | `Y` | Cycle Camera |
| `T` | — | Toggle 240Hz Pacejka Telemetry |
| `R` / `Backspace` | — | Reset to Start / Reset On-Track |

### Stage selection and practice

The selector shows the active 3D scene. A URL such as `/?map=lungcheung` opens that
course directly. The URL updates after each successful change. In a race, expand
**賽道設定 · SETUP** to switch course, mode or traffic. **T** toggles telemetry.
The red section button starts a fresh practice run that cannot set a full-course
best. **Backspace** recovers the car in place. **R** starts a full run.

The driving loop uses `FastBoatDriftCar` (120 Hz fixed timestep). The Pacejka and
Jolt implementations have their own tests. Drive logging runs only on the Vite
development server.

### 龍翔道 · Route 7

Choose **龍翔道 HK** to drive west from Kowloon Bay via Wong Tai Sin to Kwai Chung
(9.55 km). The direction selector also offers the original eastbound drive from
Kwai Chung to Kwun Tong (12.69 km). Both use the same track model. Press **C** for
the hood view and **L** to switch between day and night.

| Start | URL |
| --- | --- |
| 九龍灣 · full westbound course | `/?map=lungcheung&direction=west` |
| 彩虹交匯處 | `/?map=lungcheung&section=choi-hung` |
| 鑽石山 | `/?map=lungcheung&section=diamond-hill` |
| 黃大仙中心 | `/?map=lungcheung&section=wong-tai-sin` |
| 獅子山隧道口 | `/?map=lungcheung&section=lion-rock` |
| 龍翔道觀景台 | `/?map=lungcheung&section=lookout` |
| 呈祥道 | `/?map=lungcheung&section=ching-cheung` |
| 荔枝角 | `/?map=lungcheung&section=lai-chi-kok` |
| 葵涌 · full eastbound course | `/?map=lungcheung&direction=east` |

The westbound drive follows the opposite carriageway in the shipped
`hk_lungcheung.glb`. The route uses the part of the reference drive that overlaps
the game. The local streets before the highway and the onward drive to the port
are outside the playable course. Signs describe scenery along a single route.
Exits do not branch.

Frame 241 informed the Diamond Hill gantry and yellow footbridge, frame 295 the
curved glass walk at Temple Mall, and frames 349–367 the sound screens. Object
placement is approximate. All new scenery is generated at runtime from code.
No dashcam images or network requests for reference footage are needed.

For map edits, distances in scenery definitions are metres along the original
eastbound path. `WestboundRoute7.atStation()` converts these positions to the
measured distance along the 11.4 m wide westbound road. The GLB and track JSON
must use matching alignments. Run `npm test` to check lane projection, all seven
practice starts and a full simulated westbound drive.
