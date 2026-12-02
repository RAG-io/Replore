/**
 * Skeleton shown while a repository route streams its data. Shared by the
 * canonical `/owner/repo` paths and the `/r/owner/repo` aliases.
 */
export function RepoSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading repository</span>
      <div className="border-b border-[var(--border)] pb-4">
        <div className="skeleton h-2 w-20" />
        <div className="skeleton mt-3 h-6 w-56 max-w-full" />
        <div className="skeleton mt-3 h-2.5 w-80 max-w-full" />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="panel p-4">
          <div className="skeleton h-2 w-16" />
          <div className="skeleton mt-4 h-4 w-3/4" />
          <div className="skeleton mt-3 h-2.5 w-full" />
          <div className="skeleton mt-2.5 h-2.5 w-11/12" />
          <div className="skeleton mt-2.5 h-2.5 w-4/5" />
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="rounded-[6px] border border-[var(--border-faint)] p-3">
                <div className="skeleton h-2 w-12" />
                <div className="skeleton mt-3 h-4 w-16" />
              </div>
            ))}
          </div>
        </div>
        <div className="panel p-4">
          <div className="skeleton h-2 w-14" />
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="mt-3 flex items-center gap-2">
              <div className="skeleton h-2.5 w-2.5 rounded-full" />
              <div className="skeleton h-2.5 flex-1" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
