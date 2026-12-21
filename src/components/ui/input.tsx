import * as React from "react";
import { cn } from "@/lib/utils";

// shadcn/ui Input (copy-in component)
const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        "flex h-12 w-full rounded-2xl border border-violet-200/15 bg-white/7 px-4 text-base outline-none transition-shadow placeholder:opacity-55 focus-visible:ring-4 focus-visible:ring-violet-500/30 disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export { Input };
