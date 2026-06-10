interface ChipProps {
  libraryName: string;
  href: string;
  state?: {
    inCatalog: boolean;
    isAvailable: boolean;
    isHoldable: boolean;
    holdsCount?: number | null;
    estimatedWaitDays?: number | null;
    checkedAt?: number | null;
  };
}

/** One library's availability for one book, linking into Libby. */
export function AvailabilityChip({ libraryName, href, state }: ChipProps) {
  let className = 'chip';
  let label: string;
  if (!state || state.checkedAt == null) {
    className += ' chip-unknown';
    label = 'not checked';
  } else if (!state.inCatalog) {
    className += ' chip-missing';
    label = 'not in catalog';
  } else if (state.isAvailable) {
    className += ' chip-available';
    label = 'available now';
  } else if (state.isHoldable) {
    className += ' chip-wait';
    label =
      state.estimatedWaitDays != null
        ? `~${state.estimatedWaitDays}d wait`
        : `${state.holdsCount ?? '?'} holds`;
  } else {
    className += ' chip-missing';
    label = 'unavailable';
  }
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      <span className="chip-library">{libraryName}</span> {label}
    </a>
  );
}
