import { Compass, Gauge, X } from "lucide-react";
import ForecastChart from "@/components/forecast/ForecastChart";
import Modal from "@/components/ui/Modal";
import { requiredForecastHours, scoreColor } from "@/data/demo-forecast";
import type { DestinationRecommendation, SearchPreferences } from "@/types/connectivity";

interface ComparisonModalProps {
  items: DestinationRecommendation[];
  preferences: SearchPreferences;
  hour: number;
  onClose: () => void;
  onRemove: (id: string) => void;
}

export function ComparisonModal({ items, preferences, hour, onClose, onRemove }: ComparisonModalProps) {
  const comparisons = items.map((item) => ({ item, required: requiredForecastHours(item.forecast, preferences) }));
  const best = comparisons.find(({ required }) => required.length > 0);

  return (
    <Modal title="Location comparison" subtitle={`${items.length} of 3 locations selected`} onClose={onClose}>
      {items.length < 2 ? (
        <div className="modal-empty">
          <Gauge size={32} />
          <h3>Add at least two locations</h3>
          <p>Use the plus buttons in recommendations, then return here to compare forecasts.</p>
        </div>
      ) : (
        <>
          <div className="comparison-grid">
            {comparisons.map(({ item, required }) => {
              const winner = item.id === best?.item.id;
              return (
                <div className={`compare-card ${winner ? "winner" : ""}`} key={item.id}>
                  {winner && <span className="best-tag">Best match</span>}
                  <button type="button" onClick={() => onRemove(item.id)} aria-label={`Remove ${item.name} from comparison`}><X size={13} /></button>
                  <h3>{item.name}</h3>
                  {required.length > 0 && <strong style={{ color: scoreColor(item.score) }}>{item.score}<small>/100</small></strong>}
                  <dl>
                    <div><dt>Distance</dt><dd>{item.distance.toFixed(1)} mi</dd></div>
                    <div><dt>Required hrs avg</dt><dd>{required.length ? item.score : "—"}</dd></div>
                    <div><dt>Minimum</dt><dd>{required.length ? Math.min(...required.map((entry) => entry.score)) : "—"}</dd></div>
                    <div><dt>Weather factor</dt><dd>{item.riskFactor}</dd></div>
                    <div><dt>Best hour</dt><dd>{item.bestHour}</dd></div>
                    <div><dt>Sky obstruction</dt><dd>Not assessed</dd></div>
                  </dl>
                </div>
              );
            })}
          </div>
          {best ? (
            <>
              <div className="compare-chart">
                <ForecastChart data={best.item.forecast} hour={hour} color="#22C55E" requiredHours={best.required.map((entry) => entry.hour)} />
              </div>
              <div className="why-best">
                <Compass size={18} />
                <div>
                  <strong>Why {best.item.name} ranks first</strong>
                  <p>Locations rank by average suitability during your required hours. Ties favor a higher minimum score, fewer elevated-risk hours, then a shorter straight-line distance.</p>
                </div>
              </div>
            </>
          ) : <p>No forecast hours match the selected travel dates and required hours.</p>}
        </>
      )}
    </Modal>
  );
}
