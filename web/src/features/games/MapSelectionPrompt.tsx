import { Button } from '@/components/ui/button';

/** Shared guidance for map-based orders in both galaxy and planet views. */
export function MapSelectionPrompt({ source, action, onCancel }: { source: string; action: 'trade' | 'movement'; onCancel: () => void }) {
  return <div className="map-selection-prompt" role="status">
    <span><strong>Choose destination</strong> · {action === 'trade' ? 'Trade' : 'Move units'} from {source}. {action === 'movement' ? 'Green rings are reachable; dimmed planets are unavailable or have unknown gate capacity.' : 'Select a planet on the map.'}</span>
    <Button type="button" size="sm" variant="outline" onClick={onCancel}>Cancel selection</Button>
  </div>;
}
