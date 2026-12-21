import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// shadcn/ui Badge (copy-in component)
const badgeVariants = cva(
  "inline-flex items-center rounded-full px-2 py-0.5 text-[9.5px] font-extrabold tracking-[.8px]",
  {
    variants: {
      variant: {
        full: "bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white",
        preview: "bg-amber-400/15 text-amber-300",
        local: "bg-violet-500/20 text-violet-200",
        outline: "border border-violet-200/25",
      },
    },
    defaultVariants: { variant: "full" },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
