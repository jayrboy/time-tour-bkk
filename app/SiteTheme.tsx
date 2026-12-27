"use client";
import { createTheme, CssBaseline, ThemeProvider } from "@mui/material";
import { thTH } from "@mui/material/locale";

const theme = createTheme({
  palette: {
    primary: { main: "#00685b", dark: "#00483f" },
    secondary: { main: "#a84625" },
    text: { primary: "#143b35", secondary: "#556b66" },
    background: { default: "#fafaf6", paper: "#fff" },
  },
  typography: {
    fontFamily: '"Segoe UI", Tahoma, Arial, sans-serif',
    button: { textTransform: "none", fontWeight: 650, lineHeight: 1.4 },
  },
  shape: { borderRadius: 10 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 40 }, sizeLarge: { minHeight: 48 } },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 18 } } },
    MuiAlert: {
      styleOverrides: { message: { minWidth: 0, overflowWrap: "anywhere" } },
    },
  },
});
const thaiTheme = createTheme(theme, thTH);
export default function SiteTheme({
  children,
  lang = 0,
}: {
  children: React.ReactNode;
  lang?: number;
}) {
  return (
    <ThemeProvider theme={lang ? thaiTheme : theme}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}
