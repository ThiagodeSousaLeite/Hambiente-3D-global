const WINDOWS_STORAGE_KEY = "windows";
const HEARTBEAT_INTERVAL_MS = 5000;
const STALE_WINDOW_TIMEOUT_MS = 30000;

class LocalStorageWindowStore
{
	#key;
	#storageListener;

	constructor (key = WINDOWS_STORAGE_KEY)
	{
		this.#key = key;
		this.#storageListener = null;
	}

	read (serializedValue = localStorage.getItem(this.#key))
	{
		if (serializedValue === null) return [];

		try
		{
			let value = JSON.parse(serializedValue);
			if (!Array.isArray(value)) return null;

			return value
				.filter((win) => this.#isValidWindow(win))
				.map((win) => ({
					...win,
					lastSeen: Number.isFinite(win.lastSeen) ? win.lastSeen : Date.now()
				}));
		}
		catch (error)
		{
			console.warn("Unable to read shared window state.", error);
			return null;
		}
	}

	write (windows)
	{
		try
		{
			localStorage.setItem(this.#key, JSON.stringify(windows));
			return true;
		}
		catch (error)
		{
			console.warn("Unable to persist shared window state.", error);
			return false;
		}
	}

	subscribe (callback)
	{
		this.unsubscribe();
		this.#storageListener = (event) => {
			if (event.storageArea === localStorage && (event.key === this.#key || event.key === null))
			{
				callback(event.newValue);
			}
		};
		window.addEventListener("storage", this.#storageListener);
	}

	unsubscribe ()
	{
		if (!this.#storageListener) return;
		window.removeEventListener("storage", this.#storageListener);
		this.#storageListener = null;
	}

	#isValidWindow (win)
	{
		if (!win || (typeof win.id !== "string" && typeof win.id !== "number")) return false;
		if (!win.shape) return false;

		return [win.shape.x, win.shape.y, win.shape.w, win.shape.h]
			.every((value) => Number.isFinite(value));
	}
}

class WindowManager
{
	#windows;
	#id;
	#winData;
	#winShapeChangeCallback;
	#winChangeCallback;
	#store;
	#registered;
	#lastHeartbeat;

	constructor (store = new LocalStorageWindowStore())
	{
		this.#windows = [];
		this.#id = null;
		this.#winData = null;
		this.#winShapeChangeCallback = null;
		this.#winChangeCallback = null;
		this.#store = store;
		this.#registered = false;
		this.#lastHeartbeat = 0;

		this.#store.subscribe((serializedWindows) => {
			this.#handleExternalState(serializedWindows);
		});
	}

	init (metaData)
	{
		if (this.#registered) return;

		let now = Date.now();
		let storedWindows = this.#store.read() || [];
		this.#windows = this.#removeStaleWindows(storedWindows, now);
		this.#id = this.#createId();
		this.#winData = {
			id: this.#id,
			shape: this.getWinShape(),
			metaData: metaData,
			lastSeen: now
		};
		this.#windows.push(this.#winData);
		this.#registered = true;
		this.#lastHeartbeat = now;
		this.#store.write(this.#windows);
	}

	update (forceSync = false)
	{
		if (!this.#registered) return;

		let now = Date.now();
		let winShape = this.getWinShape();
		let shapeChanged = !this.#areShapesEqual(winShape, this.#winData.shape);
		let heartbeatDue = now - this.#lastHeartbeat >= HEARTBEAT_INTERVAL_MS;

		if (!forceSync && !shapeChanged && !heartbeatDue) return;

		this.#winData.shape = winShape;
		this.#winData.lastSeen = now;
		this.#lastHeartbeat = now;

		let storedWindows = this.#store.read();
		let nextWindows = this.#removeStaleWindows(storedWindows || this.#windows, now);
		let ownIndex = this.getWindowIndexFromId(this.#id, nextWindows);

		if (ownIndex === -1)
		{
			nextWindows.push(this.#winData);
		}
		else
		{
			nextWindows[ownIndex] = this.#winData;
		}

		let compositionChanged = this.#didWindowsChange(this.#windows, nextWindows);
		this.#windows = nextWindows;
		this.#store.write(this.#windows);

		if (shapeChanged && this.#winShapeChangeCallback)
		{
			this.#winShapeChangeCallback();
		}

		if (compositionChanged && this.#winChangeCallback)
		{
			this.#winChangeCallback();
		}
	}

	destroy ()
	{
		if (!this.#registered)
		{
			this.#store.unsubscribe();
			return;
		}

		this.#registered = false;
		this.#store.unsubscribe();

		let storedWindows = this.#store.read();
		let nextWindows = (storedWindows || this.#windows)
			.filter((win) => win.id !== this.#id);

		this.#windows = nextWindows;
		this.#store.write(this.#windows);
	}

	getWinShape ()
	{
		return {
			x: window.screenLeft,
			y: window.screenTop,
			w: window.innerWidth,
			h: window.innerHeight
		};
	}

	getWindowIndexFromId (id, windows = this.#windows)
	{
		return windows.findIndex((win) => win.id === id);
	}

	setWinShapeChangeCallback (callback)
	{
		this.#winShapeChangeCallback = callback;
	}

	setWinChangeCallback (callback)
	{
		this.#winChangeCallback = callback;
	}

	getWindows ()
	{
		return this.#windows;
	}

	getThisWindowData ()
	{
		return this.#winData;
	}

	getThisWindowID ()
	{
		return this.#id;
	}

	#handleExternalState (serializedWindows)
	{
		let nextWindows = this.#store.read(serializedWindows);
		if (nextWindows === null) return;

		if (this.#registered)
		{
			let ownIndex = this.getWindowIndexFromId(this.#id, nextWindows);
			if (ownIndex === -1)
			{
				this.#winData.lastSeen = Date.now();
				nextWindows.push(this.#winData);
				this.#store.write(nextWindows);
			}
			else
			{
				nextWindows[ownIndex] = this.#winData;
			}
		}

		let compositionChanged = this.#didWindowsChange(this.#windows, nextWindows);
		this.#windows = nextWindows;

		if (compositionChanged && this.#winChangeCallback)
		{
			this.#winChangeCallback();
		}
	}

	#didWindowsChange (previousWindows, nextWindows)
	{
		if (previousWindows.length !== nextWindows.length) return true;

		return previousWindows.some((win, index) => win.id !== nextWindows[index].id);
	}

	#removeStaleWindows (windows, now)
	{
		return windows.filter((win) => {
			if (win.id === this.#id) return true;
			return now - win.lastSeen <= STALE_WINDOW_TIMEOUT_MS;
		});
	}

	#areShapesEqual (first, second)
	{
		return first.x === second.x &&
			first.y === second.y &&
			first.w === second.w &&
			first.h === second.h;
	}

	#createId ()
	{
		if (window.crypto && typeof window.crypto.randomUUID === "function")
		{
			return window.crypto.randomUUID();
		}

		return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
	}
}

export default WindowManager;
