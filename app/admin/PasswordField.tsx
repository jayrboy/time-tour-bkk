import { useState } from "react";
import { IconButton, InputAdornment, TextField } from "@mui/material";
import { Eye, EyeOff } from "lucide-react";
import type { Translate } from "./client";

export default function PasswordField({
  t,
  name = "password",
  label,
  login = false,
  required = false,
  onFilledChange,
  helperText,
}: {
  t: Translate;
  name?: "password" | "confirmPassword";
  label: string;
  login?: boolean;
  required?: boolean;
  onFilledChange?: (filled: boolean) => void;
  helperText?: string;
}) {
  const [visible, reveal] = useState(false);
  const action = visible
    ? t("Hide password", "ซ่อนรหัสผ่าน")
    : t("Show password", "แสดงรหัสผ่าน");
  return (
    <TextField
      autoComplete={login ? "current-password" : "new-password"}
      type={visible ? "text" : "password"}
      name={name}
      required={required}
      onChange={(event) => onFilledChange?.(event.target.value !== "")}
      label={label}
      helperText={helperText}
      slotProps={{
        htmlInput: {
          maxLength: 160,
          minLength: login ? undefined : 12,
          spellCheck: false,
          autoCapitalize: "none",
          autoCorrect: "off",
        },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                type="button"
                edge="end"
                aria-label={
                  name === "password" ? action : action + " · " + label
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => reveal(!visible)}
              >
                {visible ? <Eye size={20} /> : <EyeOff size={20} />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
