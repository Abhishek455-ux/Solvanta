# ABHIVANTA ENERGY INTELLIGENCE &bull; MASTER DATASET SPECIFICATION & ENGINEERING METHODOLOGY
**Document Reference:** `AEI-DS-METHODOLOGY-2026-v4.0`  
**Governing Authority:** Abhishek Singh (Founder & Executive Director)  
**Classification:** Enterprise Technical & Academic Specification Dossier  
**Standard Compliance:** IEC 61724-1 Class A &bull; CERC DSM Regulations 2024 &bull; CEA CO₂ Baseline Database v19 &bull; RFC 4180 CSV Standard  

---

## 1. Executive Summary & Dataset Provenance

This directory (`/dataset/`) forms the **empirical single-source-of-truth** for the entire **ABHIVANTA Energy Intelligence SCADA & AI Platform**. Every metric, diurnal curve, capacity utilization factor, single-line diagram status, inverter temperature, and power market clearing rate rendered across the web platform originates directly from these structured datasets.

### 1.1 Operating Portfolio Scope
* **Total Operating Capacity:** **1,330 MW** (10 utility-scale generating facilities across 6 Indian states).
* **Technological Distribution:**
  * Solar Photovoltaic (Single-Axis Trackers & Agro-PV): **815 MW**
  * Wind Power Corridors: **195 MW**
  * Hybrid Co-Located Wind-Solar Stations: **320 MW**
  * Battery Energy Storage Systems (BESS): **325 MWh** (4-Hour Liquid-Cooled LFP)
* **Governing Leadership:** **Abhishek Singh**, Founder & Executive Director.

---

## 2. Master Dataset Directory Manifest

The `/dataset/` repository comprises **11 specialized relational CSV files** and an automated machine-readable index manifest (`master_dataset_index.json`):

| File Name | Records | Scope & Domain | Primary Use Case in Application |
| :--- | :--- | :--- | :--- |
| `plants_master_inventory.csv` | 10 Assets | Complete technical asset specifications, coordinates, inverters, and tariffs | Powers `plants.html` and the fleet capacity aggregator on `dashboard.html` |
| `daily_generation_30days.csv` | 30 Days | 30-day historical diurnal energy yields, POA irradiance, and PR % | Drives the 30-day performance trend charts on `analytics.html` |
| `hourly_diurnal_generation.csv` | 24 Hours | 24-hour diurnal generation curves (Solar, Wind, BESS charge/discharge) | Renders the real-time SCADA diurnal graph on `monitoring.html` |
| `bess_battery_storage_telemetry.csv`| 32 Racks | Cell voltages (Delta-V), SoC %, SoH %, coolant temperatures, and C-rate | Powers the 32-Rack BESS Digital Twin Matrix on `monitoring.html` |
| `iex_market_trading_96blocks.csv` | 96 Blocks | 15-Minute IEX DAM, RTM, G-DAM clearing prices, QCA schedules, DSM status | Drives the 96-block price curve and deviation meter on `trading.html` |
| `ci_open_access_banking.csv` | 6 Blocks | 15-minute DISCOM banking reconciliations, 4.2% wheeling losses, net savings | Powers the C&I Open Access banking ledger on `trading.html` |
| `inverter_health_diagnostics.csv` | 8 Units | Inverter IGBT junction temperatures, DC Voc/Isc, efficiencies, fault alarms | Powers the Predictive AI APM Thermal Stress Panel on `analytics.html` |
| `soiling_and_robotic_cleaning.csv` | 4 Blocks | Soiling ratios (SR %), dust attenuation, cleaning costs vs ROI thresholds | Drives the Autonomous Robotic Cleaning Scheduler on `analytics.html` |
| `scope2_esg_carbon_credits.csv` | 4 Portfolios| Verified CEA Baseline v19 greenhouse gas abatement ledgers and hashes | Renders the official Scope 2 Net-Zero Carbon Certificate on `trading.html` |
| `alerts_and_maintenance_logs.csv` | 4 Logs | Historical alarms, work orders, priority triage, and technician dispatch | Feeds the active notification badges and audit trails on `alerts.html` |
| `financial_opex_capex.csv` | 8 Vectors | Operational expenditures (O&M, cleaning, wheeling, insurance) & revenues | Supplies the financial revenue and EBITDA model on `analytics.html` |

---

## 3. Mathematical Formulations & Engineering Standards

### 3.1 Performance Ratio (PR %) & IEC 61724-1 Class A Standard
The Performance Ratio quantifies overall plant derating and efficiency relative to theoretical nominal DC potential:

$$PR = \left( rac{Y_f}{Y_r} ight) 	imes 100 = \left( rac{E_{	ext{AC}} / P_{	ext{nom}}}{H_{	ext{POA}} / G_{	ext{STC}}} ight) 	imes 100$$

* $E_{	ext{AC}}$: Actual measured net AC electrical energy exported to the grid ($kWh$).
* $P_{	ext{nom}}$: Installed DC nameplate capacity under Standard Test Conditions ($kW_p$).
* $H_{	ext{POA}}$: Cumulative global plane-of-array irradiance measured by calibrated thermopile pyranometers ($kWh/m^2$).
* $G_{	ext{STC}}$: Reference solar irradiance at STC ($1.0	ext{ kW/m}^2$ or $1000	ext{ W/m}^2$).
* **Abhivanta Benchmark:** Maintained between **$81.5\% 	ext{ and } 84.1\%$**, complying with IEC 61724-1 Class A utility precision.

---

### 3.2 Capacity Utilization Factor (CUF %)
Measures continuous energy productivity over period hours:

$$CUF (\%) = rac{E_{	ext{actual}} 	ext{ (MWh)}}{P_{	ext{rated}} 	ext{ (MW)} 	imes T_{	ext{hours}}} 	imes 100$$

* For Solar PV ($T = 8,760	ext{ hours/year}$): Abhivanta plants achieve **$24.5\% - 27.2\%$ CUF** using single-axis bifacial tracking.
* For Wind & Hybrid ($T = 8,760	ext{ hours/year}$): Co-located assets achieve **$38.4\% - 46.2\%$ CUF**.

---

### 3.3 PV Module Temperature Formulation (NOCT Model)
Photovoltaic cell temperature calculation under varying environmental winds and ambient temperatures:

$$T_{	ext{cell}} = T_{	ext{ambient}} + \left( rac{	ext{NOCT} - 20}{800} ight) 	imes G_{	ext{POA}}$$

* $	ext{NOCT}$: Nominal Operating Cell Temperature ($45^\circ	ext{C} \pm 2^\circ	ext{C}$).
* $G_{	ext{POA}}$: In-situ Plane of Array Irradiance ($W/m^2$).
* **Thermal Derating Penalty:** Modern n-type TOPCon modules exhibit a temperature coefficient $P_{	ext{max}}$ of $-0.30\% / ^\circ	ext{C}$ above $25^\circ	ext{C}$.

---

### 3.4 CERC Deviation Settlement Mechanism (DSM) 2024
Governed by the Central Electricity Regulatory Commission (Deviation Settlement Mechanism and Related Matters) Regulations 2024:

$$	ext{Deviation } (\Delta P) = P_{	ext{actual}} - P_{	ext{scheduled}}$$

$$	ext{Deviation \%} = \left( rac{P_{	ext{actual}} - P_{	ext{scheduled}}}{P_{	ext{scheduled}}} ight) 	imes 100$$

* **Safe Permissible Band:** **$\mathbf{\pm 10.0\%}$** of declared schedule for renewable power generators.
* **Penalty Rate:** If within $\pm 10\%$, DSM settlement rate = **₹0.00 / kWh** (Zero Penalty Zone). If deviation exceeds $\pm 10\%$, the generator pays escalating penalty tiers indexed to the grid frequency.

---

### 3.5 IEX Power Market Arbitrage Spread
Maximizes financial returns across merchant power exchanges vs. fixed Power Purchase Agreements (PPAs):

$$	ext{Net Arbitrage Margin } (	ext{INR/kWh}) = R_{	ext{RTM/DAM}} - R_{	ext{PPA}} - C_{	ext{wheeling}} - C_{	ext{degradation}}$$

* $R_{	ext{RTM}}$: Real-Time Market spot clearing rate during evening peak (₹6.42 / kWh).
* $R_{	ext{PPA}}$: Long-Term contracted baseline rate (₹2.80 / kWh).
* **Net Spread Realized:** **+₹3.62 / kWh (+129% upside)**, generating an incremental ₹1,85,400 daily margin on a 42.5 MW BESS evening dispatch.

---

### 3.6 Grid Decarbonization Baseline (CEA Database v19)
Quantifies Scope 2 carbon offsets by displacing thermal coal power from the Indian regional grid:

$$	ext{CO}_2 	ext{ Avoidance (Metric Tonnes)} = E_{	ext{generation}} 	ext{ (MWh)} 	imes 0.713 	ext{ tCO}_2/	ext{MWh}$$

* Official emission factor published by the **Central Electricity Authority (CEA)** for the Indian grid mix ($0.713	ext{ tCO}_2/	ext{MWh}$).
* Every 1,000 MWh of clean electricity generation additionally prevents the combustion of approximately **$400	ext{ metric tonnes of thermal coal}$**.

---

## 4. How the Application Uses, Takes, and Ingests This Data

When explaining this in college or presenting to institutional investors, explain that the platform ingests, processes, and stores data via **three synchronized architectural pipelines**:

```
[ 1. Physical Edge Sensors / Modbus ]    [ 2. Master CSV Datasets (/dataset/) ]    [ 3. External IEX & Grid APIs ]
                  │                                           │                                          │
        (100ms Telemetry Stream)                     (RFC 4180 Ingestion)                      (15-Min REST Query)
                  ▼                                           ▼                                          ▼
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                 ABHIVANTA SCADA INGESTION & STORAGE CORE                               │
│                             (Schema Validation &bull; In-Memory &bull; LocalStorage)                             │
└────────────────────────────────────┬───────────────────────────────────────────────────────────────────┘
                                     │
           ┌─────────────────────────┼─────────────────────────┐
           ▼                         ▼                         ▼
 [ Live Monitoring Room ]    [ Energy Analytics ]     [ Power Trading Cockpit ]
 (Substation SLD, Drone)    (CUF, PR, IGBT Anomaly)    (96-Block Curve, DSM)
```

### Pipeline A: The Automated Industrial Hardware Route (Physical Plant Telemetry)
1. **Sensor Acquisition:** Field transducers (Hall-effect CTs, PTs, RTDs, pyranometers, and BESS BMS) sample electrical parameters every **100 milliseconds**.
2. **Edge Concentration:** An industrial on-site Remote Terminal Unit (RTU) aggregates the data over Modbus RTU (RS-485) and transmits it over an underground optical fiber ring via **Modbus TCP** and **IEC 60870-5-104**.
3. **Encrypted Telemetry Tunnel:** The RTU establishes an outbound **TLS 1.3 encrypted cellular/optical tunnel** to the Abhivanta Central Cloud SCADA broker.

### Pipeline B: The CSV & Database Loading Route (Offline, Reconciliations & Audits)
1. **Dataset Ingestion Engine:** Located at `settings.html#csv-upload-section`. Operators or auditors can drag-and-drop any CSV file from the `/dataset/` directory.
2. **RFC 4180 Browser Parser:** The custom JavaScript parser reads the file client-side, validates the headers against expected schemas, and detects row counts within milliseconds.
3. **Database Commitment (`AbhivantaStorage`):**
   * If `plants_master_inventory.csv` is uploaded, it loops through each plant record, updates existing operational telemetry, and **dynamically stores newly added plant assets** (e.g., adding `PLANT-SOL-10` updates fleet capacity from 1,180 MW to 1,330 MW).
   * If `daily_generation_30days.csv` is uploaded, it re-indexes `history30Days`, refreshing the analytics charts and CUF curves immediately without page reloads.

### Pipeline C: Computational & Dispatch Logic
* **Dynamic SLD Rendering:** `monitoring.html` reads the instantaneous MW, breaker status (`CB-01 Solar`, `CB-02 BESS`), and grid frequency from the dataset, animating electrical SVG power flow vectors in real time.
* **Thermal Stress Anomaly Flagging:** `analytics.html` inspects `inverter_health_diagnostics.csv`. When `INV-04` reports an IGBT temperature of $92.4^\circ	ext{C}$ against the $125^\circ	ext{C}$ limit, the neural predictive module flags a **54-hour failure warning** and exposes a 1-click **"Auto-Generate Maintenance Work Order"** action.

---

## 5. Financial OpEx & CapEx Operational Model

To answer investor inquiries regarding project expenditure and financial viability, the platform utilizes the following empirical cost vectors:

### 5.1 Operating Expenditure (OpEx) Breakdown (1,180 MW Portfolio)
* **Preventive & Corrective O&M:** Contracted at **₹1.27 Lakhs / MW / Year**, covering field engineering personnel, electrical safety audits, tracker grease lubrication, and switchyard transformer maintenance (**₹15.00 Crores/year**).
* **Autonomous Robotic Dry Cleaning:** Automated waterless cleaning crawlers amortized at **₹4.20 Crores/year**, eliminating water hauling costs and preserving 120 million liters of water annually in arid regions (Rajasthan/Gujarat).
* **State DISCOM Transmission Wheeling & Banking Losses:** 4.2% energy wheeling deduction on open-access inter-state lines (**₹10.20 Crores/year**).
* **SCADA Platform & Cloud Telemetry:** Cloud ENOC hosting, high-throughput MQTT brokers, and IoT SIM data lines (**₹1.44 Crores/year**).

### 5.2 Revenue Generation & Unit Economics
* **Contracted PPA Base Revenue:** **₹617.40 Crores/year** (across 1,180 MW at an average tariff of ₹3.12/kWh).
* **IEX Merchant Arbitrage Upside:** **+₹26.40 Crores/year** generated by charging BESS during midday solar troughs and discharging during high-tariff evening peaks (18:00 - 22:00 IST).
* **CERC DSM Penalties Avoided:** **+₹1.80 Crores/year** through high-precision 15-minute QCA forecasting models.
* **Net Operational EBITDA:** **₹614.76 Crores/year** (Operating Profit Margin: **~95.3%**).

---
*Authored by Abhishek Singh &bull; Executive Director, ABHIVANTA Energy Intelligence*
