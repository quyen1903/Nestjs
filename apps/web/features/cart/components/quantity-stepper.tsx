import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

type QuantityStepperProps = {
  value: number;
  max: number;
  onChange: (value: number) => void;
};

export function QuantityStepper({ value, max, onChange }: QuantityStepperProps) {
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label="Decrease quantity"
        disabled={value <= 1}
        // Drops straight to the stock level when the quantity is above it.
        onClick={() => onChange(Math.max(1, Math.min(value - 1, max)))}
      >
        <Minus className="size-4" />
      </Button>
      <span
        aria-live="polite"
        aria-label={`Quantity ${value}`}
        className="grid h-10 min-w-10 place-items-center rounded-md border px-3 text-sm font-medium"
      >
        {value}
      </span>
      <Button
        variant="outline"
        size="icon"
        aria-label="Increase quantity"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
