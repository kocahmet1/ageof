// Clean contract between PixiRenderer and the AoE2 UI/HUD layer

import type { MatchConfig } from '../core/types';
import type { BuildingTypeId, FormationType, GateOrientation } from '../core/types';
import type { CameraViewport, IGameEngine, ISoundEngine } from '../core/contracts';
import type { TownPlace } from '../town/Places';

export type InteractionMode =
  | { kind: 'normal' }
  | { kind: 'build'; buildingType: BuildingTypeId }
  | { kind: 'attack_move' }
  | { kind: 'attack_ground' }
  | { kind: 'patrol' }
  | { kind: 'deploy' }
  | { kind: 'garrison' }
  | { kind: 'rally' };

export interface GatePlacementInfo {
  orientation: GateOrientation;
  isManual: boolean;
}

export interface WallDragPreviewInfo {
  active: boolean;
  buildingType: 'palisade_wall' | 'stone_wall';
  validCount: number;
  totalCount: number;
}

export interface RendererCallbacks {
  /** The player zoomed past the map into the town at this tile. */
  onStreet?: (tx: number, ty: number) => void;
  /** Somebody clicked a place that can be entered. worker: the one who is to go there, if one was selected. */
  onPlaces?: (places: readonly TownPlace[], worker: number | null, screenX: number, screenY: number) => void;
  /** The player zoomed past max RTS zoom inside the city (or pressed street-view hotkey) to enter 3D city control. */
  onZoomIntoCity?: (at: { tileX: number; tileY: number; unitId: number | null }) => void;
  /** The player took the camera back while it was following a worker. */
  onFollowEnd?: () => void;
  onSelectionChange?: (selectedIds: number[]) => void;
  onModeChange?: (mode: InteractionMode) => void;
  onHoverTileChange?: (tileX: number, tileY: number) => void;
  isModalOpen?: () => boolean;
}

export interface IPixiRenderer {
  init(
    host: HTMLElement,
    engine: IGameEngine,
    sound: ISoundEngine,
    callbacks?: RendererCallbacks,
    onProgress?: (progress: number) => void,
  ): Promise<void>;

  /** Loads what this match needs beyond the common art. */
  prepare(config: MatchConfig): Promise<void>;
  attachEngine(engine: IGameEngine): void;
  render(alpha: number, dt: number): void;

  /** Camera controls */
  centerCameraOnTile(tileX: number, tileY: number): void;
  getViewport(): CameraViewport;
  setZoom(zoom: number): void;
  /** Stay with this unit until the player moves the camera himself. */
  follow(unitId: number | null, zoom?: number): void;
  /** The next click on one of the player's workers is answered with his id; anything else with null. */
  pickWorker(done: ((id: number | null) => void) | null): void;

  /** Selection & Interaction Modes */
  getSelectedIds(): number[];
  setSelection(ids: number[]): void;
  getFormation(): FormationType;
  setFormation(formation: FormationType): void;
  getMode(): InteractionMode;
  setMode(mode: InteractionMode): void;
  cancelMode(): void;

  /** Gate & wall placement helpers */
  rotateGatePlacement(): GateOrientation;
  resetGatePlacementAuto(): void;
  getGatePlacementInfo(): GatePlacementInfo;
  getWallDragPreview(): WallDragPreviewInfo | null;

  /** The sky as drawn: hour 0..24, night 0..1, rain 0..1, wind 0..1, thunder for one frame. */
  getSky(): { hour: number; night: number; rain: number; wind: number; thunder: boolean };

  /** Visual helpers */
  triggerPing(tileX: number, tileY: number, color?: string): void;
  resize(): void;
  destroy(): void;
}
