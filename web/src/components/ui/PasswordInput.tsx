"use client";

import React, { useState, forwardRef } from "react";
import { TEXTS } from "@/lib/texts";
import { useLocale } from "@/lib/locale";
import { Input, InputProps } from "./Input";

interface PasswordInputProps extends Omit<InputProps, "type"> {
  showToggle?: boolean;
}

const EyeIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
  >
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
  >
    <path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 6.6A16.5 16.5 0 0 0 2 12s4 7 10 7a9.7 9.7 0 0 0 4-.9" />
  </svg>
);

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ showToggle = true, ...props }, ref) => {
    useLocale();
    const [showPassword, setShowPassword] = useState(false);

    const handleToggleClick = () => {
      setShowPassword(!showPassword);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        handleToggleClick();
      }
    };

    const inputType = showPassword ? "text" : "password";

    const eyeIcon = (
      <span
        onClick={handleToggleClick}
        onKeyDown={handleKeyDown}
        className="cursor-pointer flex items-center justify-center"
        role="button"
        tabIndex={0}
        aria-label={showPassword ? TEXTS.profile.hidePasswordAriaLabel : TEXTS.profile.showPasswordAriaLabel}
      >
        {showPassword ? <EyeOffIcon /> : <EyeIcon />}
      </span>
    );

    return (
      <Input
        ref={ref}
        type={inputType}
        rightIcon={showToggle ? eyeIcon : undefined}
        {...props}
      />
    );
  }
);

PasswordInput.displayName = "PasswordInput";

export default PasswordInput;