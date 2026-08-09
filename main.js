import WindowManager from "./WindowManager.js";

const THREE_API = THREE;
const REFERENCE_FPS = 60;
const REFERENCE_FALLOFF = 0.05;
const DAMPING_RATE = -Math.log(1 - REFERENCE_FALLOFF) * REFERENCE_FPS;
const MAX_DELTA_TIME = 0.1;

const app = {
	initialized: false,
	disposed: false,
	running: false,
	startupTimer: null,
	animationFrame: null,
	previousFrameTime: null,
	windowManager: null
};

const sceneState = {
	camera: null,
	scene: null,
	renderer: null,
	world: null,
	cubes: [],
	offset: {x: 0, y: 0},
	offsetTarget: {x: 0, y: 0}
};

let startOfDay = new Date();
startOfDay.setHours(0, 0, 0, 0);
startOfDay = startOfDay.getTime();

function getSharedTime ()
{
	return (Date.now() - startOfDay) / 1000;
}

function initializeApplication ()
{
	if (app.initialized || app.disposed) return;
	app.initialized = true;

	// Some browsers briefly report an incorrect screen position during navigation.
	app.startupTimer = window.setTimeout(() => {
		if (app.disposed) return;

		initializeScene();
		initializeWindowManagement();
		resizeScene();
		updateWindowOffset(false);

		app.running = true;
		app.animationFrame = requestAnimationFrame(animationLoop);
	}, 500);
}

function initializeScene ()
{
	sceneState.scene = new THREE_API.Scene();
	sceneState.scene.background = new THREE_API.Color(0x000000);

	sceneState.camera = new THREE_API.OrthographicCamera(
		0,
		window.innerWidth,
		0,
		window.innerHeight,
		-10000,
		10000
	);
	sceneState.camera.position.z = 2.5;
	sceneState.scene.add(sceneState.camera);

	sceneState.renderer = new THREE_API.WebGLRenderer({antialias: true, depthBuffer: true});
	sceneState.renderer.setPixelRatio(window.devicePixelRatio || 1);
	sceneState.renderer.domElement.id = "scene";
	document.body.appendChild(sceneState.renderer.domElement);

	sceneState.world = new THREE_API.Object3D();
	sceneState.scene.add(sceneState.world);
}

function initializeWindowManagement ()
{
	app.windowManager = new WindowManager();
	app.windowManager.setWinShapeChangeCallback(() => updateWindowOffset(true));
	app.windowManager.setWinChangeCallback(rebuildWindowObjects);
	app.windowManager.init({foo: "bar"});
	rebuildWindowObjects();
}

function rebuildWindowObjects ()
{
	disposeWindowObjects();

	let windows = app.windowManager.getWindows();
	for (let index = 0; index < windows.length; index++)
	{
		let windowData = windows[index];
		let color = new THREE_API.Color();
		color.setHSL(index * 0.1, 1, 0.5);

		let size = 100 + index * 50;
		let cube = new THREE_API.Mesh(
			new THREE_API.BoxGeometry(size, size, size),
			new THREE_API.MeshBasicMaterial({color: color, wireframe: true})
		);

		cube.position.x = windowData.shape.x + windowData.shape.w * 0.5;
		cube.position.y = windowData.shape.y + windowData.shape.h * 0.5;
		sceneState.world.add(cube);
		sceneState.cubes.push(cube);
	}
}

function update (deltaTime)
{
	app.windowManager.update();

	let smoothing = 1 - Math.exp(-DAMPING_RATE * deltaTime);
	sceneState.offset.x += (sceneState.offsetTarget.x - sceneState.offset.x) * smoothing;
	sceneState.offset.y += (sceneState.offsetTarget.y - sceneState.offset.y) * smoothing;
	sceneState.world.position.set(sceneState.offset.x, sceneState.offset.y, 0);

	let sharedTime = getSharedTime();
	let windows = app.windowManager.getWindows();
	let objectCount = Math.min(sceneState.cubes.length, windows.length);

	for (let index = 0; index < objectCount; index++)
	{
		let cube = sceneState.cubes[index];
		let windowData = windows[index];
		let targetX = windowData.shape.x + windowData.shape.w * 0.5;
		let targetY = windowData.shape.y + windowData.shape.h * 0.5;

		cube.position.x += (targetX - cube.position.x) * smoothing;
		cube.position.y += (targetY - cube.position.y) * smoothing;
		cube.rotation.x = sharedTime * 0.5;
		cube.rotation.y = sharedTime * 0.3;
	}
}

function render ()
{
	sceneState.renderer.render(sceneState.scene, sceneState.camera);
}

function animationLoop (frameTime)
{
	if (!app.running) return;

	let elapsedMilliseconds = app.previousFrameTime === null
		? 1000 / REFERENCE_FPS
		: frameTime - app.previousFrameTime;
	let deltaTime = Math.min(elapsedMilliseconds / 1000, MAX_DELTA_TIME);
	app.previousFrameTime = frameTime;

	update(deltaTime);
	render();
	app.animationFrame = requestAnimationFrame(animationLoop);
}

function updateWindowOffset (useSmoothing = true)
{
	sceneState.offsetTarget.x = -window.screenX;
	sceneState.offsetTarget.y = -window.screenY;

	if (!useSmoothing)
	{
		sceneState.offset.x = sceneState.offsetTarget.x;
		sceneState.offset.y = sceneState.offsetTarget.y;
	}
}

function resizeScene ()
{
	if (!sceneState.camera || !sceneState.renderer) return;

	sceneState.camera.left = 0;
	sceneState.camera.right = window.innerWidth;
	sceneState.camera.top = 0;
	sceneState.camera.bottom = window.innerHeight;
	sceneState.camera.updateProjectionMatrix();

	sceneState.renderer.setPixelRatio(window.devicePixelRatio || 1);
	sceneState.renderer.setSize(window.innerWidth, window.innerHeight);
}

function disposeWindowObjects ()
{
	for (let cube of sceneState.cubes)
	{
		sceneState.world.remove(cube);
		cube.geometry.dispose();
		disposeMaterial(cube.material);
	}

	sceneState.cubes = [];
}

function disposeMaterial (material)
{
	let materials = Array.isArray(material) ? material : [material];

	for (let currentMaterial of materials)
	{
		for (let value of Object.values(currentMaterial))
		{
			if (value && value.isTexture) value.dispose();
		}
		currentMaterial.dispose();
	}
}

function disposeApplication ()
{
	if (app.disposed) return;
	app.disposed = true;
	app.running = false;

	if (app.startupTimer !== null) clearTimeout(app.startupTimer);
	if (app.animationFrame !== null) cancelAnimationFrame(app.animationFrame);
	if (app.windowManager) app.windowManager.destroy();

	if (sceneState.world) disposeWindowObjects();
	if (sceneState.renderer) sceneState.renderer.dispose();
}

function handleVisibilityChange ()
{
	if (document.visibilityState === "hidden") return;

	if (!app.initialized)
	{
		initializeApplication();
	}
	else if (app.windowManager)
	{
		app.windowManager.update(true);
		app.previousFrameTime = null;
	}
}

function handlePageHide (event)
{
	if (!event.persisted) disposeApplication();
}

let shouldClearStorage = new URLSearchParams(window.location.search).get("clear");
if (shouldClearStorage)
{
	localStorage.clear();
}
else
{
	document.addEventListener("visibilitychange", handleVisibilityChange);
	window.addEventListener("load", handleVisibilityChange);
	window.addEventListener("resize", resizeScene);
	window.addEventListener("pagehide", handlePageHide);
	window.addEventListener("beforeunload", disposeApplication);
}
