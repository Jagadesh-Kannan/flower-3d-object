import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createHibiscusFlowerModel } from './createHibiscusFlowerModel.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfd8dc');

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(0.4, 0.55, 2.6);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.32, 0);
controls.enableDamping = true;

// key light: soft overhead-front diffuse (overcast daylight)
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(1.2, 2.0, 1.6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 0.1;
key.shadow.camera.far = 8;
key.shadow.bias = -0.0015;
scene.add(key);

// fill: cool ambient/sky bounce
const fill = new THREE.HemisphereLight(0xdfeeff, 0x9a8f6a, 1.1);
scene.add(fill);

// front-low fill so the near petal (facing away from the key light) doesn't read as flat black
const frontFill = new THREE.DirectionalLight(0xffffff, 0.9);
frontFill.position.set(0, -0.5, 2.5);
scene.add(frontFill);

// rim/environment light for waxy column + droplet highlights
const rim = new THREE.DirectionalLight(0xfff4e0, 0.6);
rim.position.set(-1.5, 1.0, -1.2);
scene.add(rim);

// ground contact shadow catcher
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.ShadowMaterial({ opacity: 0.22 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -2.1;
ground.receiveShadow = true;
scene.add(ground);

const { root } = createHibiscusFlowerModel();
scene.add(root);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
