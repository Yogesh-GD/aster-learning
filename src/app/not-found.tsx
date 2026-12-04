import Link from "next/link";

export default function NotFound() {
  return <main className="mx-auto grid min-h-[70vh] w-full max-w-xl place-content-center px-6 text-center"><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#60746a]">404 · Page not found</p><h1 className="mt-4 text-4xl">This page wandered off.</h1><p className="mt-3 text-sm leading-7 text-[#66736b]">The page may have moved, or the link may be out of date.</p><Link className="mx-auto mt-7 rounded-md bg-[#315b49] px-5 py-3 text-sm font-medium text-white" href="/">Back to Aster Learning</Link></main>;
}
