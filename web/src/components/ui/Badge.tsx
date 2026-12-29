import React from "react";

export type BadgeVariant = "neutral" | "accent" | "status";
export type StatusColor = "success" | "warning" | "danger";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  statusColor?: StatusColor;
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = "neutral",
  statusColor = "success",
  dot = false,
  className = "",
  children,
  ...props
}) => {
  if (variant === "status" || dot) {
    const dotColors: Record<StatusColor, string> = {
      success: "bg-[#1E9E5A]",
      warning: "bg-[#D98A00]",
      danger: "bg-[#C0392B]",
    };

    return (
      <span
        className={`inline-flex items-center gap-[8px] text-[14.5px] text-[#0B1536] font-sans ${className}`.trim()}
        {...props}
      >
        <span
          className={`w-[8px] h-[8px] rounded-full flex-none ${dotColors[statusColor]}`}
          aria-hidden="true"
        />
        {children}
      </span>
    );
  }

  // Styles pilules d'après Admin-Base-Connaissance.html et Notifications.html
  const variantStyles = {
    neutral:
      "h-[26px] px-[11px] border border-[#DDE3EE] bg-[#F6F8FC] text-[#566079] text-[12.5px]",
    accent:
      "h-[28px] px-[11px] border border-[#C9DBFA] bg-[#F3F7FE] text-[#0F4FB8] text-[12.5px] font-medium",
    status: "",
  };

  return (
    <span
      className={`inline-flex items-center rounded-[999px] font-sans ${variantStyles[variant]} ${className}`.trim()}
      {...props}
    >
      {children}
    </span>
  );
};

export default Badge;
