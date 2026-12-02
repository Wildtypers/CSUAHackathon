import { ChevronRight, Info } from "lucide-react";
import Modal from "@/components/ui/Modal";
import type { DataMode, ModelInfo } from "@/types/connectivity";

const steps = [
  "Open-Meteo hourly forecast",
  "Rain + showers (mm/h)",
  "ITU-R P.838-3 attenuation",
  "Signal power index",
  "Required-hours ranking",
];

interface MethodologyModalProps {
  model?: ModelInfo;
  mode: DataMode;
  onClose: () => void;
}

export function MethodologyModal({ model, mode, onClose }: MethodologyModalProps) {
  return (
    <Modal title="How SignalScout works" subtitle={`Model ${model?.version ?? "—"} · weather-related Starlink suitability`} onClose={onClose}>
      <div className="method-pipeline">
        {steps.map((label, index) => (
          <div key={label}>
            <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <strong>{label}</strong>
            {index < steps.length - 1 && <ChevronRight aria-hidden="true" />}
          </div>
        ))}
      </div>
      <div className="method-copy">
        {mode === "demo" && (
          <div className="disclosure"><Info size={17} /><p>Demo mode is on. Every weather value and score shown is simulated and does not come from the model below.</p></div>
        )}
        <h3>Rain attenuation model</h3>
        <p>
          Hourly liquid rainfall <code>R</code> is the sum of Open-Meteo <code>rain</code> and <code>showers</code> for the preceding hour (mm/h).
          Specific attenuation follows ITU-R P.838-3, <code>γ = k·R^α</code> dB/km, with coefficients from ITU-Rpy for {model?.polarization_tilt_deg ?? 45}° polarization tilt
          {model && <> (downlink {model.downlink.frequency_ghz} GHz: k={model.downlink.k}, α={model.downlink.alpha}; uplink {model.uplink.frequency_ghz} GHz: k={model.uplink.k}, α={model.uplink.alpha})</>}.
        </p>
        <p>
          The rain layer top is the forecast freezing level plus {model?.rain_height_offset_km ?? 0.36} km (after ITU-R P.839). Its depth above the ground,
          <code> H</code>, falls back to {model?.fallback_rain_layer_depth_km ?? 2} km when the freezing level or ground elevation is missing. The slant path is
          <code> L = H / sin θ</code> at an assumed {model?.elevation_angle_deg ?? 45}° elevation, and attenuation is <code>A = γ·L</code> dB, computed for uplink and downlink.
          The larger value, after adding cloud loss, sets the score.
        </p>
        <h3>Cloud attenuation</h3>
        <p>
          Cloud loss follows {model?.cloud.recommendation ?? "ITU-R P.840-7"}: <code>A_C = L_c·K_l / sin θ</code> dB, with <code>K_l</code> evaluated at {model?.cloud.temperature_c ?? 0} °C
          {model && <> (downlink {model.cloud.downlink_k_l}, uplink {model.cloud.uplink_k_l} (dB/km)/(g/m³))</>}. It is added to the rain loss on each link.
          Open-Meteo does not forecast cloud liquid water, so <code>L_c</code> is estimated as the P.840 climatological reduced liquid water exceeded {model?.cloud.exceedance_probability_pct ?? 1}% of
          an average year at the location, multiplied by the larger of the forecast low and mid cloud cover fractions. High cloud is treated as ice and ignored.
          This scaling is an uncalibrated SignalScout assumption, not part of P.840. In the Bay Area a fully overcast low-cloud hour costs about 6 points. If low or mid cloud cover is missing, cloud loss is omitted.
        </p>
        <h3>Score</h3>
        <p>
          <code>score = 100 × 10^(−A/10)</code>, the share of received signal power remaining after modeled rain and cloud loss. Bands: Excellent ≥ 90, Good ≥ 80, Moderate ≥ 70,
          Elevated ≥ 55, High below 55. These thresholds are provisional. Missing rainfall gives an Unknown score and is never treated as zero.
          The score is not an outage probability, uptime, or speed. Humidity, temperature, wind, high cloud, and precipitation probability are shown but not scored.
        </p>
        <h3>Recommendations</h3>
        <p>
          Locations within the straight-line radius are compared over the required hours on the chosen dates (Pacific time). Ranking uses the highest minimum hourly score,
          then the highest average, then the shortest distance. Locations with incomplete forecasts are flagged and not ranked. Map cells show hourly scores; cards show trip aggregates.
        </p>
        {model && model.limitations.length > 0 && (
          <>
            <h3>Known limitations</h3>
            <ul>{model.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul>
          </>
        )}
        <div className="disclosure">
          <Info size={17} />
          <p>
            Candidate coordinates come from a California campground dataset. Access rules, installation feasibility, and sky obstructions are unverified.
            Actual Starlink performance also depends on service availability, network load, and a clear view of the sky. This model has not been validated against measured Starlink performance.
          </p>
        </div>
      </div>
    </Modal>
  );
}
