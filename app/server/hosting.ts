// The local Vercel emulator still serves HTTP and runs the local worker.
export function isVercel(env = process.env) {
  return (
    env.VERCEL_ENV !== "development" && (env.VERCEL === "1" || !!env.VERCEL_ENV)
  );
}

export function secureRequest(protocol: string, env = process.env) {
  return protocol === "https:" || isVercel(env);
}

export function appEnvironment(env = process.env) {
  if (env.VERCEL_ENV)
    return env.VERCEL_ENV === "production" ? "Production" : "UAT";
  // Local maintenance of the live Atlas database uses the same audit scope.
  return env.MONGODB_URI?.startsWith("mongodb+srv://") ? "Production" : "UAT";
}

export const environment = appEnvironment();
