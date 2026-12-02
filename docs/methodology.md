# SignalScout weather-related Starlink suitability methodology

Model: `starlink-rain-attenuation`, version `0.2.0` (`backend/app/config.py`).

SignalScout estimates how much **forecast rain and cloud** may weaken a Starlink user
terminal's signal, hour by hour, around San Francisco and Los Angeles. The result is a
0–100 **weather-related signal power index**. Rain dominates; cloud adds at most a few
points. It is a physics-informed, deterministic
estimate. It has **not** been validated against measured Starlink performance.

The score is not an outage probability, guaranteed uptime, measured or predicted
throughput, actual Starlink service availability, or confirmed installation
feasibility.

## 1. Weather data source

[Open-Meteo forecast API](https://open-meteo.com/en/docs) (`https://api.open-meteo.com/v1/forecast`),
free tier, no API key. The backend requests 72 hourly steps starting at the current
hour (`forecast_hours=72`) with `timeformat=unixtime` (UTC), Fahrenheit, mph and mm.

| Variable | Unit | Semantics | Used for |
| --- | --- | --- | --- |
| `rain` | mm | Large-scale rain, total for the preceding hour | Score |
| `showers` | mm | Convective rain, total for the preceding hour | Score |
| `freezing_level_height` | m above sea level | Instantaneous | Rain layer depth |
| `elevation` (response field) | m | 90 m DEM ground height | Rain layer depth |
| `snowfall` | cm | Total for the preceding hour | Snow warning only |
| `weather_code` | WMO code | Preceding hour | Thunderstorm warning only |
| `temperature_2m` | °F | Instantaneous | Display, freezing warning |
| `wind_speed_10m` | mph | Instantaneous | Display, wind warning |
| `precipitation_probability` | % | Preceding hour | Display only |
| `cloud_cover_low` | % | Instantaneous, clouds and fog below ~3 km | Score (cloud liquid water) |
| `cloud_cover_mid` | % | Instantaneous, clouds at ~3–8 km | Score (cloud liquid water) |
| `cloud_cover` | % | Instantaneous, total | Display only |
| `relative_humidity_2m` | % | Instantaneous | Display only |

The backend verifies the returned `hourly_units` and rejects responses in
unexpected units.

### Time handling

All timestamps are UTC internally and in the API (ISO 8601 with `Z`). Each hourly
record at time `T` describes the interval `[T − 1 h, T]` (Open-Meteo's
preceding-hour accumulation), exposed as `interval_start` and `time`. User-facing
schedules use `America/Los_Angeles`. A record belongs to a user's required hours
when its `interval_start`, in Pacific time, falls on a selected date and within
`[start_hour, end_hour)`.

### Missing and invalid data

Missing (`null`), non-finite, wrong-type, negative precipitation and out-of-range
percentages become `null`. **Missing rainfall is never treated as zero.** If
either `rain` or `showers` is missing, the hour has `score: null`,
`risk_level: "Unknown"` and `data_status: "missing_rainfall"`. If either
`cloud_cover_low` or `cloud_cover_mid` is missing, the cloud term is omitted: the
cloud fields are `null` and the score reflects rain only.

## 2. Equations

### Rain rate

```
R = rain + showers                       [mm/h]
```

Open-Meteo's `precipitation` equals `rain + showers + snowfall`. `rain` and
`showers` are separate, non-overlapping liquid components, so their sum is the
liquid total without double counting. Snowfall is excluded from `R`. An hourly
total equals the mean rate over that hour, which is lower than short peak intensities.

### Specific attenuation (ITU-R P.838-3)

```
γ_R = k · R^α                            [dB/km]
```

`k` and `α` come from [ITU-R P.838-3](https://www.itu.int/rec/R-REC-P.838-3-200503-I/en)
through [ITU-Rpy](https://itu-rpy.readthedocs.io/) (`itur.models.itu838`), which
combines the horizontal and vertical coefficients for the path elevation `θ` and
polarization tilt `τ`:

```
k = [k_H + k_V + (k_H − k_V) cos²θ cos 2τ] / 2
α = [k_H α_H + k_V α_V + (k_H α_H − k_V α_V) cos²θ cos 2τ] / (2k)
```

With τ = 45°, `cos 2τ = 0`, so `k` is the mean of `k_H` and `k_V`.

| Link | Frequency | k | α |
| --- | --- | --- | --- |
| Downlink | 12 GHz | 0.024203 | 1.151599 |
| Uplink | 14.25 GHz | 0.041319 | 1.095200 |

A unit test checks the 12 GHz H/V coefficients against P.838-3 Table 5
(k_H = 0.02386, α_H = 1.1825, k_V = 0.02455, α_V = 1.1216).

### Rain layer depth (after ITU-R P.839)

[ITU-R P.839](https://www.itu.int/rec/R-REC-P.839) gives the mean rain height as
`h_R = h_0 + 0.36 km`, where `h_0` is the mean annual 0 °C isotherm height. SignalScout
substitutes the **hourly forecast freezing-level height** for `h_0`. This is an
approximation inspired by P.839, not the recommendation's climatological method.

```
h_R = freezing_level_height / 1000 + 0.36       [km]
H   = max(h_R − ground_elevation / 1000, 0)     [km]
```

If the freezing level or ground elevation is unavailable, `H` falls back to 2 km.
If `h_R` is at or below the ground, `H = 0` and there is no liquid-rain path (as in
ITU-R P.618). Each hour reports `rain_layer_source` (`freezing_level` or `fallback`).

### Slant path and attenuation

```
L = H / sin θ                            [km]
A = γ_R · L                              [dB]
```

Uplink and downlink rain attenuation are computed separately.

### Cloud attenuation (ITU-R P.840-7)

[ITU-R P.840-7](https://www.itu.int/rec/R-REC-P.840-7-201712-I/en) gives cloud
attenuation along a slant path as

```
A_C = L_c · K_l(f, 0 °C) / sin θ         [dB]
```

where `K_l` is the specific attenuation coefficient in (dB/km)/(g/m³), from the
double-Debye water permittivity model, computed by ITU-Rpy (`itur.models.itu840`) at
0 °C, and `L_c` is the columnar cloud liquid water in kg/m².

| Link | Frequency | K_l |
| --- | --- | --- |
| Downlink | 12 GHz | 0.132679 |
| Uplink | 14.25 GHz | 0.185986 |

**Open-Meteo does not forecast cloud liquid water**, only cloud cover fractions.
SignalScout therefore estimates `L_c` with a heuristic that is **not part of P.840**:

```
f_cloud = max(cloud_cover_low, cloud_cover_mid) / 100
L_c     = L_red(lat, lon, p = 1%) · f_cloud            [kg/m²]
```

`L_red(p)` is the P.840 climatological reduced cloud liquid water exceeded `p`% of an
average year, read from the ITU digital maps bundled with ITU-Rpy (about 1.1° grid).
`max(low, mid)` assumes the layers overlap as much as possible. High cloud (above
~8 km) is mostly ice and is excluded. This scaling has not been calibrated against
observed liquid water or Starlink performance.

Example at 45° elevation: `L_red(1%)` is about 1.02 kg/m² in San Francisco and about
0.47 kg/m² in Los Angeles. A fully overcast low-cloud hour without rain therefore
gives about 0.27 dB uplink loss (score ≈ 94) in San Francisco and 0.12 dB
(score ≈ 97) in Los Angeles.

### Total attenuation

```
A_link = A_R,link + A_C,link
A      = max(A_up, A_down)
```

Rain and cloud loss are added per link, as in the rain + cloud term of ITU-R P.618
(without scintillation or gaseous absorption). The conservative value sets the score.
At 14.25 GHz this is the uplink. Responses report rain-only
`downlink_attenuation_db` / `uplink_attenuation_db`, the cloud terms
`downlink_cloud_attenuation_db` / `uplink_cloud_attenuation_db`, the estimate
`cloud_liquid_water_kg_per_m2`, and the combined `attenuation_db`.

### Score

```
score = 100 × 10^(−A / 10)
```

This is the percentage of received signal power remaining after modeled rain and
cloud attenuation. It is clamped to [0, 100] and rounded to 3 decimals in API responses.

## 3. Modeling assumptions (`backend/app/config.py`)

| Constant | Value |
| --- | --- |
| `DOWNLINK_FREQUENCY_GHZ` | 12.0 |
| `UPLINK_FREQUENCY_GHZ` | 14.25 |
| `DEFAULT_ELEVATION_ANGLE_DEG` | 45 |
| `POLARIZATION_TILT_DEG` | 45 |
| `FALLBACK_RAIN_LAYER_DEPTH_KM` | 2.0 |
| `RAIN_HEIGHT_OFFSET_KM` | 0.36 |
| `CLOUD_EXCEEDANCE_PROBABILITY_PCT` | 1.0 |
| `CLOUD_TEMPERATURE_C` | 0.0 |

## 4. Score interpretation and provisional risk thresholds

| Score | Label | Equivalent attenuation |
| --- | --- | --- |
| ≥ 90 | Excellent | ≤ 0.46 dB |
| ≥ 80 | Good | ≤ 0.97 dB |
| ≥ 70 | Moderate | ≤ 1.55 dB |
| ≥ 55 | Elevated | ≤ 2.60 dB |
| < 55 | High | > 2.60 dB |
| `null` | Unknown | rainfall missing |

These thresholds are **provisional**. They have not been calibrated against
Starlink link margins or observed outages. Hours below 70 count as elevated-risk
periods in recommendations.

Example: freezing level 2,200 m, ground 20 m, so H = 2.54 km and L = 3.59 km.

| R (mm/h) | A_down (dB) | A_up (dB) | Score |
| --- | --- | --- | --- |
| 1 | 0.09 | 0.15 | 96.6 |
| 3.2 | 0.33 | 0.53 | 88.5 |
| 10 | 1.23 | 1.85 | 65.3 |

## 5. Additional risk factors (reported separately, never scored)

* **Snow**: any forecast `snowfall` > 0 cm.
* **Thunderstorm**: WMO weather codes 95, 96 or 99.
* **Installation wind**: sustained 10 m wind ≥ 25 mph (lower bound of Beaufort 6).
* **Installation freezing**: temperature ≤ 32 °F with rain or snowfall in the same hour.

Total and high cloud cover, humidity, temperature, wind and precipitation
probability are displayed but add no numerical penalty. Low and mid cloud enter the
score only through the cloud attenuation term in section 2. Sky obstruction (terrain, buildings, tree
canopy) is always reported as `unknown`.

## 6. Recommendations

For each candidate location (California campground coordinates from
`frontend/src/data/californiaCampgrounds.json`, filtered to the supported region):

1. Calculate the straight-line (haversine) distance from the start.
2. Exclude locations outside the requested radius.
3. Keep hourly records inside the selected dates and required hours.
4. Calculate the average hourly score.
5. Calculate the minimum hourly score.
6. Group consecutive hours below 70 into elevated-risk periods.
7. Flag locations with missing required hours or missing rainfall as
   `data_complete: false`. They are listed after ranked locations with `rank: null`.
8. Rank complete locations by highest minimum, then highest average, then shortest
   distance, then ID.
9. Return a deterministic text explanation.

Hourly map scores (`HourlyPrediction.score`) are distinct from trip aggregates
(`minimum_score`, `average_score`). The app does not report driving distances,
travel times, legal camping status, site access or installation permission.

## 7. Geographic coverage

* Two supported regions, each a 50-mile radius around a center:
  * `san-francisco`: 37.7749, −122.4194 (default).
  * `los-angeles`: 34.0522, −118.2437, from the
    [City of Los Angeles biodiversity report](https://sanitation.lacity.gov/cs/groups/public/documents/document/y250/mdi0/~edisp/cnt024743.pdf#page=14), p. 14.
* A coordinate or starting point is supported if it lies within 50 straight-line
  miles of either center. Candidate destinations from both regions are kept.
* `/api/heatmap?region=` samples a square grid of display cells around the chosen
  region's center (default 10 mi spacing, configurable 5–25 mi). With 10 mi spacing
  the grid has 73 cells (San Francisco) or 71 cells (Los Angeles) inside the radius. The frontend requests the grid
  for the region containing the applied starting point.
* Grid spacing controls only display sampling. It says nothing about the resolution
  or accuracy of the underlying weather model, which Open-Meteo selects
  automatically (`best_match`).
* Forecasts are fetched in batches of 50 coordinates (at most 3 concurrently) and
  cached in memory per coordinate for 30 minutes within the same UTC hour. If a
  refresh fails, cached data up to 6 hours old is served with `forecast.stale: true`.
  Moving the timeline in the frontend never triggers new weather requests.

## 8. API contracts

All responses include `model` (name, version, coefficients, assumptions,
limitations) and `forecast` (`provider`, `fetched_at`, `stale`). TypeScript mirrors
are in `frontend/src/types/connectivity.ts`.

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | `{status, model_version, cached_locations, time}` |
| `GET /api/connectivity?latitude=&longitude=` | 72 `HourlyPrediction` records for one coordinate, plus `region` and `distance_from_region_center_miles`. 422 outside both regions, 503 if the forecast is unavailable. |
| `GET /api/heatmap?resolution_miles=10&region=san-francisco` | `region`, `center`, `times[]` plus cells with `scores[]`, `rain_rate_mm_per_h[]`, `precipitation_probability_pct[]` and `cloud_cover_pct[]` aligned to `times`. |
| `POST /api/recommend` | Body `{start, radius_miles, start_date, end_date, start_hour, end_hour, equipment}`. Returns `window.required_times`, `ranking_rule` and ranked `destinations[]` with hourly predictions. 422 if no forecast hours match. |

`HourlyPrediction` fields: `time`, `interval_start`, `score`, `risk_level`,
`data_status`, `rain_rate_mm_per_h`, `rain_mm`, `showers_mm`, `snowfall_cm`,
`precipitation_probability_pct`, `cloud_cover_pct`, `cloud_cover_low_pct`,
`cloud_cover_mid_pct`, `temperature_f`,
`relative_humidity_pct`, `wind_speed_mph`, `weather_code`,
`freezing_level_height_m`, `rain_height_km`, `rain_layer_depth_km`,
`rain_layer_source`, `path_length_km`, `downlink_specific_attenuation_db_per_km`,
`uplink_specific_attenuation_db_per_km`, `downlink_attenuation_db`,
`uplink_attenuation_db`, `cloud_liquid_water_kg_per_m2`,
`downlink_cloud_attenuation_db`, `uplink_cloud_attenuation_db`, `attenuation_db`,
`warnings[]`. `model.cloud` reports the P.840 settings (`recommendation`,
`liquid_water_source`, `exceedance_probability_pct`, `temperature_c`,
`downlink_k_l`, `uplink_k_l`).

## 9. Known limitations

* Hourly rainfall totals understate short, intense rain cells.
* A single uniform rain rate along a simplified slant path. This is not a full
  ITU-R P.618 calculation: no horizontal path reduction, vertical adjustment
  factors or rain-rate exceedance statistics.
* Cloud liquid water is not forecast. It is estimated from P.840 climatology scaled
  by forecast low/mid cloud cover, an uncalibrated heuristic that cannot tell thin
  stratus from water-laden cumulus.
* Gaseous absorption, tropospheric scintillation, wet-antenna and snow-on-dish
  losses are ignored.
* Fixed 45° elevation. Real Starlink satellites move continuously and use varying
  elevation angles.
* Coefficients assume linear polarization at a 45° tilt. Starlink's actual
  polarization and link budget are not public, and are not modeled.
* Freezing-level height stands in for the P.839 0 °C isotherm.
* Forecast uncertainty is not propagated. `precipitation_probability` is shown
  but does not change the score.
* Sky obstructions, terrain, network congestion and service availability are not modeled.
* Risk thresholds are provisional and uncalibrated.

## 10. Future work

* **Validation with [WetLinks](https://github.com/sys-uos/WetLinks)**: compare
  predicted attenuation with WetLinks' measured Starlink performance alongside
  co-located weather observations, then calibrate risk thresholds.
* **Terrain obstruction modeling**: horizon masks from a DEM (and, where licensed,
  canopy and building data) to replace `sky_obstruction: "unknown"`.
* **Cellular connectivity**: a separate model behind the same API shape. The
  Starlink model lives in `backend/app/models/starlink/` so other models can be
  added without changing it.
* Full ITU-R P.618 path attenuation, and a sub-hourly rain-rate distribution.

## 11. Demo mode

Setting `NEXT_PUBLIC_DATA_MODE=demo` in the frontend replaces all API calls with
deterministic simulated data shaped like the live API. It is labeled "Demo" in the
UI. The app never switches to demo data when a live request fails.

## References

* Open-Meteo API documentation: https://open-meteo.com/en/docs
* ITU-R P.838-3, Specific attenuation model for rain: https://www.itu.int/rec/R-REC-P.838-3-200503-I/en
* ITU-R P.839, Rain height model: https://www.itu.int/rec/R-REC-P.839
* ITU-Rpy: https://itu-rpy.readthedocs.io/
* WetLinks: https://github.com/sys-uos/WetLinks
