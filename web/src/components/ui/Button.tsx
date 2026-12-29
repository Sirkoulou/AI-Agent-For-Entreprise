import React from "react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline" | "ghost" | "soft";
  size?: "sm" | "md" | "lg" | "mobile";
  fullWidth?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "primary",
      size = "md",
      fullWidth = false,
      className = "",
      disabled,
      children,
      type = "button",
      ...props
    },
    ref
  ) => {
    // Styles de base conformes au design system AI-Entreprise
    const baseStyles =
      "inline-flex items-center justify-center font-medium transition-colors font-sans rounded-[999px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-3 focus-visible:outline-[#9CC2F7] focus-visible:outline-offset-2";

    // Variantes (UN SEUL bleu #1565E0 pour tous les boutons selon GEMINI.md)
    const variantStyles = {
      primary: "bg-[#1565E0] text-white border-0 hover:bg-[#0F4FB8]",
      outline: "border border-[#1565E0] bg-white text-[#1565E0] hover:bg-[#E4EEFD]",
      ghost: "bg-transparent text-[#0B1536] border-0 hover:bg-[#E4EEFD]",
      soft: "bg-[#E4EEFD] text-[#0F4FB8] font-semibold border-0 hover:bg-[#DCE8FC]",
    };

    // Hauteurs : 38px desktop compact, 44/46px desktop form, 48px mobile
    const sizeStyles = {
      sm: "h-[32px] px-[14px] text-[13px]",
      md: "h-[38px] px-[18px] text-[14.5px]",
      lg: "h-[44px] md:h-[46px] px-[20px] text-[15px]",
      mobile: "h-[48px] px-[20px] text-[15px]",
    };

    const widthStyle = fullWidth ? "w-full" : "";

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${widthStyle} ${className}`.trim()}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";

export default Button;
