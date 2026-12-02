import { Compass, Gauge, X } from "lucide-react";
import ForecastChart from "@/components/forecast/ForecastChart";
import Modal from "@/components/ui/Modal";
import type { DestinationRecommendation } from "@/types/connectivity";
import { formatBayAreaTime, formatScore, scoreColor } from "@/utils/forecast";

interface ComparisonModalProps {
  items: DestinationRecommendation[];
  times: readonly string[];
  requiredTimes: readonly string[];
  rankingRule?: string;
  hourIndex: number;
  onClose: () => void;
  onRemove: (id: string) => void;
}

export function ComparisonModal({ items, times, requiredTimes, rankingRule, hourIndex, onClose, onRemove }: ComparisonModalProps) {
  // Backend ranks are authoritative; the best compared item is the one ranked highest.
  const best = items
    .filter((item) => item.rank !== null)
    .reduce<DestinationRecommendation | undefined>((top, item) => !top || item.rank! < top.rank! ? item : top, undefined);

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
            {items.map((item) => {
              const winner = item.id === best?.id;
              const elevatedHours = item.elevated_risk_periods.reduce((sum, period) => sum + period.hours, 0);
              return (
                <div className={`compare-card ${winner ? "winner" : ""}`} key={item.id}>
                  {winner && <span className="best-tag">Best match</span>}
                  <button type="button" onClick={() => onRemove(item.id)} aria-label={`Remove ${item.name} from comparison`}><X size={13} /></button>
                  <h3>{item.name}</h3>
                  {item.data_complete && <strong style={{ color: scoreColor(item.minimum_score) }}>{formatScore(item.minimum_score, 1)}<small>/100 min</small></strong>}
                  <dl>
                    <div><dt>Distance</dt><dd>{item.distance_miles.toFixed(1)} mi straight-line</dd></div>
                    <div><dt>Required hrs avg</dt><dd>{item.data_complete ? formatScore(item.average_score, 1) : "—"}</dd></div>
                    <div><dt>Minimum</dt><dd>{item.data_complete ? formatScore(item.minimum_score, 1) : "—"}</dd></div>
                    <div><dt>Elevated-risk hours</dt><dd>{item.data_complete ? elevatedHours : "—"}</dd></div>
                    <div><dt>Weather warnings</dt><dd>{item.warning_types.length ? item.warning_types.join(", ").replaceAll("_", " ") : "None"}</dd></div>
                    <div><dt>Best hour</dt><dd>{item.best_time ? formatBayAreaTime(item.best_time, { weekday: "short", hour: "numeric" }) : "—"}</dd></div>
                    <div><dt>Sky obstruction</dt><dd>Not assessed</dd></div>
                  </dl>
                </div>
              );
            })}
          </div>
          {best ? (
            <>
              <div className="compare-chart">
                <ForecastChart data={best.hourly} times={times} hourIndex={hourIndex} color="#22C55E" requiredTimes={requiredTimes} />
              </div>
              <div className="why-best">
                <Compass size={18} />
                <div>
                  <strong>Why {best.name} ranks first</strong>
                  <p>{best.explanation} {rankingRule}</p>
                </div>
              </div>
            </>
          ) : <p>None of the compared locations has a complete forecast for the required hours.</p>}
        </>
      )}
    </Modal>
  );
}
