import './styles.css';
import { createScene } from './scene/setup';

const container = document.getElementById('viewport');
if (!container) {
  throw new Error('Missing #viewport element');
}

const { renderer, scene, camera, controls, placeholder } = createScene(container);

// Phase 1 only: slow placeholder rotation so the deploy can be eyeballed.
// From Phase 3 on, all motion reads from physics state (no faked visuals).
renderer.setAnimationLoop(() => {
  placeholder.rotation.z += 0.005;
  controls.update();
  renderer.render(scene, camera);
});
