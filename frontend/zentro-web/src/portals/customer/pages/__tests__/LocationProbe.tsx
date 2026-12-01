import { useLocation } from 'react-router-dom';

/** Test-only: renders the current path + query so tests can assert navigation. */
export function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}
