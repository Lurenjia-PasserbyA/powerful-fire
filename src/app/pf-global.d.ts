import type { GameLoop } from '../core/loop';
import type { Camera } from '../render/camera';
import type { GameWorld } from '../shared/sim/world';
import type { DebugHandle } from './debug';
import type { AudioBus } from '../audio/audiobus';
import type { SaveManager } from '../save/manager';
import type { TouchController } from '../ui/touch';
import type { StartMenu } from '../ui/start-menu';
import type { SettingsPanel } from '../ui/settings';
import type { GameSettings } from './settings';

declare global {
  interface Window {
    __PF__?: {
      world: GameWorld;
      camera: Camera;
      loop: GameLoop;
      backend: string;
      renderer: unknown;
      layers: unknown;
      shop: { open(): void; close(): void; toggle(): void; isOpen(): boolean };
      audio: AudioBus;
      save: SaveManager;
      net?: unknown;
      touch: TouchController;
      startMenu: StartMenu;
      edu?: import('../ui/education-panel').EducationPanel | null;
      settings: GameSettings;
      settingsPanel: SettingsPanel;
      camp: {
        openUpgrade(): void;
        closeUpgrade(): void;
        toggleUpgrade(): void;
        isUpgradeOpen(): boolean;
        refresh(): void;
      };
      debug: DebugHandle;
    };
  }
}

export {};
