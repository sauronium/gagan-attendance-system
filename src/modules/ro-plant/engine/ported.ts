import type * as THREE from 'three';
import * as raw from './collision';

// Types for the collision code carried over unchanged from the first version of the twin.
export interface Collider { box: THREE.Box3; id: string; label: string; category: string; walkableTop: boolean }

export interface CollisionWorldApi {
  colliders: Collider[];
  addBox(min: number[], max: number[], meta?: object): void;
  findSafePosition(x: number, z: number, y?: number, radius?: number, height?: number): { x: number; y: number; z: number };
}

export interface WalkerApi {
  position: THREE.Vector3;
  yaw: number;
  readonly radius: number;
  readonly standHeight: number;
  readonly isPointerLocked: boolean;
  virtualMove: { x: number; z: number };
  onLockChange: ((locked: boolean) => void) | null;
  activate(at: { x: number; y: number; z: number }, look?: { x: number; y: number; z: number }): void;
  deactivate(): void;
  lookAtPoint(x: number, y: number, z: number): void;
  requestPointerLock(): void;
  update(dt: number): void;
  dispose(): void;
}

export const CollisionWorld = raw.CollisionWorld as unknown as new (three: typeof THREE) => CollisionWorldApi;
export const FirstPersonController = raw.FirstPersonController as unknown as
  new (three: typeof THREE, camera: THREE.Camera, el: HTMLElement, world: CollisionWorldApi) => WalkerApi;

/** Parts the plant builders register for per-frame motion. */
export type AnimatedPart =
  | { type: 'spinX' | 'spinY'; mesh: THREE.Object3D; speed: number }
  | { type: 'pulseZ'; mesh: THREE.Object3D; speed: number; amp: number; baseZ: number }
  | { type: 'liquid'; mesh: THREE.Object3D; speed: number; amp: number; baseY: number }
  | { type: 'uvGlow' | 'beacon'; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> };
