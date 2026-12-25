// @ts-nocheck
/**
 * collision.js
 * 3D Bounding-Box Collision World & First-Person Traversal Controller for Three.js.
 * Ensures every solid mesh computes proper geometry/world bounding boxes and prevents
 * the First-Person camera from clipping or passing through any equipment, pipe, rail, or wall.
 */
class CollisionWorld {
    constructor(THREE) {
      this.THREE = THREE;
      this.colliders = [];
      this.debugGroup = new THREE.Group();
      this.debugGroup.name = 'BoundingBoxDebugGroup';
      this.debugGroup.visible = false;

      // Room interior playable limits (inside perimeter walls)
      this.roomBounds = {
        minX: -21.2,
        maxX: 21.2,
        minZ: -13.2,
        maxZ: 13.2,
        maxY: 8.2
      };
    }

    /**
     * Add an explicit axis-aligned world bounding box
     */
    addBox(minArr, maxArr, meta = {}) {
      const THREE = this.THREE;
      const box = new THREE.Box3(
        new THREE.Vector3(minArr[0], minArr[1], minArr[2]),
        new THREE.Vector3(maxArr[0], maxArr[1], maxArr[2])
      );
      if (box.isEmpty()) return null;
      const entry = {
        box,
        id: meta.id || `col-${this.colliders.length}`,
        label: meta.label || 'Structure',
        category: meta.category || 'structure',
        walkableTop: !!meta.walkableTop
      };
      this.colliders.push(entry);
      return entry;
    }

    /**
     * Compute proper geometry & world-space bounding boxes from a 3D Object / Machine Group.
     * Supports:
     *  - mode: 'hull'   -> single tight outer Box3 around all solid meshes in object3D
     *  - mode: 'meshes' -> individual tight Box3 per solid child Mesh (ideal for concave frames, pipes, stairs)
     */
    addFromObject(object3D, options = {}) {
      const THREE = this.THREE;
      const mode = options.mode || 'meshes';
      const pad = options.padding || 0;
      const minSize = options.minSize || 0.08;

      object3D.updateWorldMatrix(true, true);

      if (mode === 'hull') {
        const hull = new THREE.Box3();
        object3D.traverse((child) => {
          if (!child.isMesh || child.userData.noCollide) return;
          if (!child.geometry.boundingBox) {
            child.geometry.computeBoundingBox();
          }
          if (!child.geometry.boundingSphere) {
            child.geometry.computeBoundingSphere();
          }
          const worldBox = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld);
          hull.union(worldBox);
        });
        if (!hull.isEmpty()) {
          if (pad !== 0) hull.expandByScalar(pad);
          this.colliders.push({
            box: hull,
            id: options.id || object3D.name || `hull-${this.colliders.length}`,
            label: options.label || object3D.name || 'Equipment',
            category: options.category || 'machine',
            walkableTop: !!options.walkableTop
          });
        }
        return;
      }

      // 'meshes' mode: compute exact world Box3 for each solid mesh
      const candidateBoxes = [];
      object3D.traverse((child) => {
        if (!child.isMesh || child.userData.noCollide) return;
        if (!child.geometry.boundingBox) {
          child.geometry.computeBoundingBox();
        }
        if (!child.geometry.boundingSphere) {
          child.geometry.computeBoundingSphere();
        }
        const b = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld);
        const size = new THREE.Vector3();
        b.getSize(size);
        // Skip microscopic decorative rivets/labels smaller than minSize on multiple axes
        if (size.x < minSize && size.z < minSize && size.y < minSize) return;
        if (pad !== 0) b.expandByScalar(pad);
        candidateBoxes.push({
          box: b,
          walkableTop: !!(child.userData.walkableTop || options.walkableTop),
          category: child.userData.colliderCategory || options.category || 'machine',
          label: child.userData.colliderLabel || options.label || object3D.name || 'Equipment'
        });
      });

      // Prune boxes strictly contained inside larger sibling boxes (unless walkableTop differs)
      for (let i = 0; i < candidateBoxes.length; i++) {
        const a = candidateBoxes[i];
        let contained = false;
        for (let j = 0; j < candidateBoxes.length; j++) {
          if (i === j) continue;
          const b = candidateBoxes[j];
          if (a.walkableTop !== b.walkableTop) continue;
          if (b.box.containsBox(a.box)) {
            // Break ties deterministically if identical boxes
            if (a.box.equals(b.box) && i < j) continue;
            contained = true;
            break;
          }
        }
        if (!contained) {
          this.colliders.push({
            box: a.box,
            id: `${options.id || 'mesh'}-${this.colliders.length}`,
            label: a.label,
            category: a.category,
            walkableTop: a.walkableTop
          });
        }
      }
    }

    /**
     * Build/Rebuild visual Box3Helper wireframes for all registered colliders
     */
    rebuildDebugHelpers() {
      const THREE = this.THREE;
      while (this.debugGroup.children.length > 0) {
        const c = this.debugGroup.children.pop();
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      }

      const colorByCat = {
        machine: 0x1f4fd8,
        pipe: 0xb45309,
        walkway: 0xb7791f,
        wall: 0xb4281f,
        structure: 0x0e7490
      };

      for (const col of this.colliders) {
        const hex = col.walkableTop ? 0x15803d : (colorByCat[col.category] || 0x1f4fd8);
        const helper = new THREE.Box3Helper(col.box, hex);
        if (helper.material) {
          helper.material.transparent = true;
          helper.material.opacity = 0.78;
          helper.material.depthWrite = false;
        }
        this.debugGroup.add(helper);
      }
    }

    setDebugVisible(visible) {
      this.debugGroup.visible = !!visible;
    }

    /**
     * Test whether a vertical player AABB at (px, py, pz) with given radius & height overlaps any blocking collider
     */
    isPositionClear(px, py, pz, radius, height) {
      const rb = this.roomBounds;
      if (px - radius < rb.minX || px + radius > rb.maxX || pz - radius < rb.minZ || pz + radius > rb.maxZ) {
        return false;
      }
      const minX = px - radius;
      const maxX = px + radius;
      const minY = py + 0.03;
      const maxY = py + height;
      const minZ = pz - radius;
      const maxZ = pz + radius;

      for (let i = 0; i < this.colliders.length; i++) {
        const b = this.colliders[i].box;
        if (maxX > b.min.x && minX < b.max.x &&
            maxY > b.min.y && minY < b.max.y &&
            maxZ > b.min.z && minZ < b.max.z) {
          return false;
        }
      }
      return true;
    }

    /**
     * Find nearest collision-free floor/platform position to (targetX, targetZ)
     */
    findSafePosition(targetX, targetZ, preferredY = 0, radius = 0.46, height = 1.78) {
      const rb = this.roomBounds;
      const cx = Math.max(rb.minX + radius + 0.1, Math.min(rb.maxX - radius - 0.1, targetX));
      const cz = Math.max(rb.minZ + radius + 0.1, Math.min(rb.maxZ - radius - 0.1, targetZ));

      // Check preferredY first, then ground Y=0
      const candidateYs = preferredY > 0.05 ? [preferredY, 0] : [0];
      for (const y of candidateYs) {
        if (this.isPositionClear(cx, y, cz, radius, height)) {
          return { x: cx, y, z: cz };
        }
      }

      // Spiral radial search outward up to 8 meters to guarantee non-overlapping spawn
      for (let dist = 0.5; dist <= 9.0; dist += 0.45) {
        const steps = 16;
        for (let s = 0; s < steps; s++) {
          const ang = (s / steps) * Math.PI * 2;
          const tx = Math.max(rb.minX + radius + 0.1, Math.min(rb.maxX - radius - 0.1, cx + Math.cos(ang) * dist));
          const tz = Math.max(rb.minZ + radius + 0.1, Math.min(rb.maxZ - radius - 0.1, cz + Math.sin(ang) * dist));
          if (this.isPositionClear(tx, 0, tz, radius, height)) {
            return { x: tx, y: 0, z: tz };
          }
        }
      }

      // Ultimate fallback: center main walkway corridor
      return { x: 0, y: 0, z: 0 };
    }
  }

  /**
   * First-Person Traversal Controller with Sub-Stepped 3D AABB Swept Collision,
   * Smooth Wall Sliding, Catwalk Stair Climbing, Sprint, Crouch, Jump, Pointer-Lock + Drag-Look.
   */
  class FirstPersonController {
    constructor(THREE, camera, domElement, collisionWorld) {
      this.THREE = THREE;
      this.camera = camera;
      this.domElement = domElement;
      this.world = collisionWorld;

      this.enabled = false;
      this.isPointerLocked = false;
      this.isDraggingLook = false;
      this.lastMouse = { x: 0, y: 0 };

      // Player physical dimensions (meters)
      // Radius 0.46m >> camera.near (0.08m), guaranteeing zero frustum near-plane wall slicing
      this.radius = 0.46;
      this.standHeight = 1.78;
      this.crouchHeight = 1.08;
      this.standEye = 1.65;
      this.crouchEye = 0.96;
      this.stepHeight = 0.34;

      this.currentHeight = this.standHeight;
      this.currentEye = this.standEye;

      // Player feet state
      this.position = new THREE.Vector3(-14.5, 0, 0);
      this.velocity = new THREE.Vector3(0, 0, 0);
      this.yaw = 0;    // radians around Y
      this.pitch = 0;  // radians up/down
      this.onGround = true;
      this.crouching = false;
      this.headBobTimer = 0;
      this.lastBlockedBy = null;

      // Input state (Keyboard + On-Screen Virtual Pad)
      this.keys = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        sprint: false,
        crouch: false,
        jump: false
      };
      this.virtualMove = { x: 0, z: 0 };

      this._bindEvents();
    }

    _bindEvents() {
      this._onKeyDown = (e) => {
        if (!this.enabled) return;
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;

        switch (e.code) {
          case 'KeyW':
          case 'ArrowUp':
            this.keys.forward = true; e.preventDefault(); break;
          case 'KeyS':
          case 'ArrowDown':
            this.keys.backward = true; e.preventDefault(); break;
          case 'KeyA':
          case 'ArrowLeft':
            this.keys.left = true; e.preventDefault(); break;
          case 'KeyD':
          case 'ArrowRight':
            this.keys.right = true; e.preventDefault(); break;
          case 'ShiftLeft':
          case 'ShiftRight':
            this.keys.sprint = true; break;
          case 'KeyC':
          case 'ControlLeft':
            this.keys.crouch = true; break;
          case 'Space':
            if (this.onGround) {
              this.velocity.y = 6.2;
              this.onGround = false;
            }
            e.preventDefault();
            break;
        }
      };

      this._onKeyUp = (e) => {
        switch (e.code) {
          case 'KeyW':
          case 'ArrowUp':
            this.keys.forward = false; break;
          case 'KeyS':
          case 'ArrowDown':
            this.keys.backward = false; break;
          case 'KeyA':
          case 'ArrowLeft':
            this.keys.left = false; break;
          case 'KeyD':
          case 'ArrowRight':
            this.keys.right = false; break;
          case 'ShiftLeft':
          case 'ShiftRight':
            this.keys.sprint = false; break;
          case 'KeyC':
          case 'ControlLeft':
            this.keys.crouch = false; break;
        }
      };

      this._onPointerLockChange = () => {
        this.isPointerLocked = (document.pointerLockElement === this.domElement);
        if (this.onLockChange) this.onLockChange(this.isPointerLocked);
      };

      this._onMouseMove = (e) => {
        if (!this.enabled) return;
        const sensitivity = 0.0021;
        if (this.isPointerLocked) {
          this.yaw -= e.movementX * sensitivity;
          this.pitch -= e.movementY * sensitivity;
          this.pitch = Math.max(-1.46, Math.min(1.46, this.pitch));
        } else if (this.isDraggingLook) {
          const dx = e.clientX - this.lastMouse.x;
          const dy = e.clientY - this.lastMouse.y;
          this.lastMouse.x = e.clientX;
          this.lastMouse.y = e.clientY;
          this.yaw -= dx * 0.0032;
          this.pitch -= dy * 0.0032;
          this.pitch = Math.max(-1.46, Math.min(1.46, this.pitch));
        }
      };

      this._onMouseDown = (e) => {
        if (!this.enabled) return;
        if (!this.isPointerLocked && e.button === 0) {
          this.isDraggingLook = true;
          this.lastMouse.x = e.clientX;
          this.lastMouse.y = e.clientY;
        }
      };

      this._onMouseUp = () => {
        this.isDraggingLook = false;
      };

      window.addEventListener('keydown', this._onKeyDown, { passive: false });
      window.addEventListener('keyup', this._onKeyUp);
      document.addEventListener('pointerlockchange', this._onPointerLockChange);
      window.addEventListener('mousemove', this._onMouseMove);
      this.domElement.addEventListener('mousedown', this._onMouseDown);
      window.addEventListener('mouseup', this._onMouseUp);
    }

    dispose() {
      this.exitPointerLock();
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      document.removeEventListener('pointerlockchange', this._onPointerLockChange);
      window.removeEventListener('mousemove', this._onMouseMove);
      this.domElement.removeEventListener('mousedown', this._onMouseDown);
      window.removeEventListener('mouseup', this._onMouseUp);
    }

    requestPointerLock() {
      if (this.enabled && this.domElement.requestPointerLock) {
        this.domElement.requestPointerLock();
      }
    }

    exitPointerLock() {
      if (document.pointerLockElement === this.domElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    }

    /**
     * Activate First-Person traversal safely at given coordinates looking toward lookTarget
     */
    activate(spawnPos, lookTarget) {
      this.enabled = true;
      this.velocity.set(0, 0, 0);
      this.keys.forward = this.keys.backward = this.keys.left = this.keys.right = false;

      const safe = this.world.findSafePosition(
        spawnPos.x,
        spawnPos.z,
        spawnPos.y || 0,
        this.radius,
        this.standHeight
      );
      this.position.set(safe.x, safe.y, safe.z);
      this.onGround = true;

      if (lookTarget) {
        const dx = lookTarget.x - this.position.x;
        const dz = lookTarget.z - this.position.z;
        const dy = (lookTarget.y || this.standEye) - (this.position.y + this.standEye);
        const horiz = Math.max(0.001, Math.hypot(dx, dz));
        this.yaw = Math.atan2(-dx, -dz);
        this.pitch = Math.max(-1.2, Math.min(1.2, Math.atan2(dy, horiz)));
      }
      this._syncCamera(0);
    }

    deactivate() {
      this.enabled = false;
      this.isDraggingLook = false;
      this.keys.forward = this.keys.backward = this.keys.left = this.keys.right = false;
      this.exitPointerLock();
    }

    /**
     * Look smoothly at a 3D target point
     */
    lookAtPoint(x, y, z) {
      const dx = x - this.position.x;
      const dz = z - this.position.z;
      const dy = y - (this.position.y + this.currentEye);
      const horiz = Math.max(0.001, Math.hypot(dx, dz));
      this.yaw = Math.atan2(-dx, -dz);
      this.pitch = Math.max(-1.4, Math.min(1.4, Math.atan2(dy, horiz)));
      this._syncCamera(0);
    }

    /**
     * Advance First-Person physics & collision resolution
     */
    update(rawDt) {
      if (!this.enabled) return;
      const dt = Math.min(0.05, Math.max(0.0005, rawDt));

      // Handle crouch height transition (check ceiling headroom before standing back up!)
      let wantCrouch = this.keys.crouch;
      if (!wantCrouch && this.currentHeight < this.standHeight - 0.05) {
        if (!this.world.isPositionClear(this.position.x, this.position.y, this.position.z, this.radius * 0.95, this.standHeight)) {
          wantCrouch = true;
        }
      }
      this.crouching = wantCrouch;
      const targetH = wantCrouch ? this.crouchHeight : this.standHeight;
      const targetEye = wantCrouch ? this.crouchEye : this.standEye;
      this.currentHeight += (targetH - this.currentHeight) * Math.min(1, dt * 12);
      this.currentEye += (targetEye - this.currentEye) * Math.min(1, dt * 12);

      // Desired horizontal velocity in world XZ
      const forwardInput = (this.keys.forward ? 1 : 0) - (this.keys.backward ? 1 : 0) + this.virtualMove.z;
      const strafeInput = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0) + this.virtualMove.x;

      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      // Forward vector for camera facing -Z rotated by yaw is (-sinY, 0, -cosY)
      // Right vector is (cosY, 0, -sinY)
      let wishX = (-sinY * forwardInput) + (cosY * strafeInput);
      let wishZ = (-cosY * forwardInput) + (-sinY * strafeInput);
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 1e-4) {
        wishX /= Math.max(1, wishLen);
        wishZ /= Math.max(1, wishLen);
      }

      const topSpeed = this.crouching ? 2.6 : (this.keys.sprint ? 7.4 : 4.5);
      const accel = this.onGround ? 14.0 : 5.0;
      this.velocity.x += (wishX * topSpeed - this.velocity.x) * Math.min(1, accel * dt);
      this.velocity.z += (wishZ * topSpeed - this.velocity.z) * Math.min(1, accel * dt);

      // Gravity
      this.velocity.y -= 19.6 * dt;
      if (this.velocity.y < -22) this.velocity.y = -22;

      this.lastBlockedBy = null;

      // 4 substeps per frame to eliminate high-speed tunneling
      const substeps = 4;
      const subDt = dt / substeps;
      for (let step = 0; step < substeps; step++) {
        this._stepPhysics(subDt);
      }

      // Subtle walk head-bob
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.onGround && horizSpeed > 0.35) {
        this.headBobTimer += dt * (this.keys.sprint ? 12.5 : 8.8);
      } else {
        this.headBobTimer = 0;
      }
      const bobOffset = this.onGround && horizSpeed > 0.35
        ? Math.sin(this.headBobTimer) * 0.028 * Math.min(1, horizSpeed / 4.5)
        : 0;

      this._syncCamera(bobOffset);
    }

    _stepPhysics(subDt) {
      const r = this.radius;
      const h = this.currentHeight;
      const colliders = this.world.colliders;
      const rb = this.world.roomBounds;
      const eps = 0.0015;

      let px = this.position.x;
      let py = this.position.y;
      let pz = this.position.z;
      let stepUpTargetY = null;

      // 1. Move along X and resolve X-axis bounding-box collisions
      const dx = this.velocity.x * subDt;
      px += dx;
      if (px - r < rb.minX) { px = rb.minX + r; this.velocity.x = 0; }
      if (px + r > rb.maxX) { px = rb.maxX - r; this.velocity.x = 0; }

      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        const b = col.box;
        if (px + r <= b.min.x || px - r >= b.max.x) continue;
        if (pz + r <= b.min.z || pz - r >= b.max.z) continue;
        if (py + h <= b.min.y || py + 0.02 >= b.max.y) continue;

        // Check walkable stair/step climb
        if (col.walkableTop && b.max.y <= py + this.stepHeight && b.max.y > py + 0.01) {
          if (this.world.isPositionClear(px, b.max.y + 0.01, pz, r * 0.96, h)) {
            stepUpTargetY = stepUpTargetY === null ? b.max.y : Math.max(stepUpTargetY, b.max.y);
            continue;
          }
        }

        this.lastBlockedBy = col.label;
        const overlapLeft = (px + r) - b.min.x;
        const overlapRight = b.max.x - (px - r);
        if (overlapLeft < overlapRight) {
          px = b.min.x - r - eps;
        } else {
          px = b.max.x + r + eps;
        }
        this.velocity.x = 0;
      }

      // 2. Move along Z and resolve Z-axis bounding-box collisions
      const dz = this.velocity.z * subDt;
      pz += dz;
      if (pz - r < rb.minZ) { pz = rb.minZ + r; this.velocity.z = 0; }
      if (pz + r > rb.maxZ) { pz = rb.maxZ - r; this.velocity.z = 0; }

      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        const b = col.box;
        if (px + r <= b.min.x || px - r >= b.max.x) continue;
        if (pz + r <= b.min.z || pz - r >= b.max.z) continue;
        const testY = stepUpTargetY !== null ? stepUpTargetY : py;
        if (testY + h <= b.min.y || testY + 0.02 >= b.max.y) continue;

        if (col.walkableTop && b.max.y <= testY + this.stepHeight && b.max.y > testY + 0.01) {
          if (this.world.isPositionClear(px, b.max.y + 0.01, pz, r * 0.96, h)) {
            stepUpTargetY = stepUpTargetY === null ? b.max.y : Math.max(stepUpTargetY, b.max.y);
            continue;
          }
        }

        this.lastBlockedBy = col.label;
        const overlapFront = (pz + r) - b.min.z;
        const overlapBack = b.max.z - (pz - r);
        if (overlapFront < overlapBack) {
          pz = b.min.z - r - eps;
        } else {
          pz = b.max.z + r + eps;
        }
        this.velocity.z = 0;
      }

      if (stepUpTargetY !== null) {
        py = stepUpTargetY;
        if (this.velocity.y < 0) this.velocity.y = 0;
        this.onGround = true;
      }

      // 3. Move along Y (gravity / jump / landing on elevated catwalk or floor)
      const prevY = py;
      py += this.velocity.y * subDt;
      let grounded = false;

      if (py <= 0) {
        py = 0;
        this.velocity.y = 0;
        grounded = true;
      }
      if (py + h > rb.maxY) {
        py = rb.maxY - h;
        if (this.velocity.y > 0) this.velocity.y = 0;
      }

      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        const b = col.box;
        if (px + r - 0.02 <= b.min.x || px - r + 0.02 >= b.max.x) continue;
        if (pz + r - 0.02 <= b.min.z || pz - r + 0.02 >= b.max.z) continue;
        if (py + h <= b.min.y || py >= b.max.y) continue;

        if (this.velocity.y <= 0 && prevY >= b.max.y - 0.14) {
          // Land cleanly on top of box
          py = b.max.y;
          this.velocity.y = 0;
          grounded = true;
        } else if (this.velocity.y > 0 && prevY + h <= b.min.y + 0.14) {
          // Hit underside of overhead pipe / catwalk deck
          py = b.min.y - h - eps;
          this.velocity.y = 0;
        }
      }

      // 4. Final corner depenetration safety pass
      for (let i = 0; i < colliders.length; i++) {
        const b = colliders[i].box;
        if (px + r <= b.min.x || px - r >= b.max.x) continue;
        if (pz + r <= b.min.z || pz - r >= b.max.z) continue;
        if (py + h <= b.min.y + 0.02 || py + 0.03 >= b.max.y) continue;

        const ox1 = (px + r) - b.min.x;
        const ox2 = b.max.x - (px - r);
        const oz1 = (pz + r) - b.min.z;
        const oz2 = b.max.z - (pz - r);
        const minOx = Math.min(ox1, ox2);
        const minOz = Math.min(oz1, oz2);

        if (minOx < minOz) {
          px = ox1 < ox2 ? b.min.x - r - eps : b.max.x + r + eps;
          this.velocity.x = 0;
        } else {
          pz = oz1 < oz2 ? b.min.z - r - eps : b.max.z + r + eps;
          this.velocity.z = 0;
        }
      }

      this.onGround = grounded;
      this.position.set(px, py, pz);
    }

    _syncCamera(bobOffset) {
      this.camera.position.set(
        this.position.x,
        this.position.y + this.currentEye + bobOffset,
        this.position.z
      );
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.yaw;
      this.camera.rotation.x = this.pitch;
      this.camera.rotation.z = 0;
    }
  }

  export { CollisionWorld };
  export { FirstPersonController };

