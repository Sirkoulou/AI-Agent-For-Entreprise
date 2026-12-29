import React from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helperText,
      leftIcon,
      rightIcon,
      className = "",
      disabled,
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

    const baseInputStyles =
      "w-full box-border h-[46px] rounded-[10px] bg-white text-[15px] text-[#0B1536] placeholder-[#6B7388] border transition-colors outline-none focus:border-[#1565E0] focus-visible:outline focus-visible:outline-3 focus-visible:outline-[#9CC2F7] focus-visible:outline-offset-2 disabled:bg-[#F6F8FC] disabled:border-[#DDE3EE] disabled:text-[#5F6880] disabled:cursor-not-allowed";

    const borderStyle = error
      ? "border-[#F3C2C2] focus:border-[#A11D1D]"
      : "border-[#C5CDDD]";

    const paddingStyle = leftIcon
      ? rightIcon
        ? "pl-[40px] pr-[40px]"
        : "pl-[40px] pr-[14px]"
      : rightIcon
      ? "pl-[14px] pr-[40px]"
      : "px-[14px]";

    const inputElement = (
      <div className="relative flex items-center w-full">
        {leftIcon && (
          <span className="absolute left-[12px] flex items-center pointer-events-none text-[#566079]">
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          className={`${baseInputStyles} ${borderStyle} ${paddingStyle} ${className}`.trim()}
          {...props}
        />
        {rightIcon && (
          <span className="absolute right-[12px] flex items-center text-[#566079]">
            {rightIcon}
          </span>
        )}
      </div>
    );

    if (label || error || helperText) {
      return (
        <label
          htmlFor={inputId}
          className="flex flex-col gap-[7px] text-[14.5px] font-medium text-[#0B1536] w-full"
        >
          {label && <span>{label}</span>}
          {inputElement}
          {error && (
            <span role="alert" className="text-[13px] text-[#A11D1D] font-normal">
              {error}
            </span>
          )}
          {!error && helperText && (
            <span className="text-[13px] text-[#566079] font-normal">
              {helperText}
            </span>
          )}
        </label>
      );
    }

    return inputElement;
  }
);

Input.displayName = "Input";

export default Input;
