export function PrivateLoading({ message = "Checking private access…" }: { message?: string }) {
  return <main id="main-content" className="private-loading" role="status" aria-live="polite"><span className="loading-dot" aria-hidden="true" />{message}</main>;
}
