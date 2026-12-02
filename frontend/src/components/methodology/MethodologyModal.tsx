import { ChevronRight, Info } from "lucide-react";
import Modal from "@/components/ui/Modal";

const steps = [
  "Geographic coordinates",
  "Simulated weather",
  "Rain adjustment",
  "Suitability score",
  "Location ranking",
];

export function MethodologyModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How SignalScout works" subtitle="MVP scoring methodology" onClose={onClose}>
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
        <h3>Simulated weather and ranking</h3>
        <p>The demo uses simulated weather and a rain penalty to estimate Starlink suitability on a scale of 0–100. Higher scores reflect more favorable modeled conditions. Locations rank by average suitability during the selected dates and required connectivity hours. Ties favor a higher minimum score, fewer elevated-risk hours, then a shorter straight-line distance.</p>
        <h3>Candidate locations and setup</h3>
        <p>A California campground dataset supplies candidate coordinates. Access rules, installation feasibility, and sky obstructions are unverified. Check local requirements and the sky view at the site before setting up equipment.</p>
        <div className="disclosure">
          <Info size={17} />
          <p>Weather values and suitability scores in this demo are simulated. The score describes modeled environmental conditions. Actual performance also depends on service availability, network conditions, and a clear view of the sky.</p>
        </div>
      </div>
    </Modal>
  );
}
