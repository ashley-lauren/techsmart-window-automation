const TECHSMART_HOST = "platform.techsmart.codes";

const PRESENTATION_ZOOM = 0.9;

let leftWindowId = null;
let rightWindowId = null;


// ==========================================================
// IDENTIFY TECHSMART PRESENTATION TABS
// ==========================================================

function isTechSmartTab(tab) {
  if (!tab.url) return false;

  try {
    return new URL(tab.url).hostname === TECHSMART_HOST;
  } catch {
    return false;
  }
}


function getSide(tab) {
  const title = tab.title || "";

  if (title.startsWith("LEFT -")) return "LEFT";
  if (title.startsWith("RIGHT -")) return "RIGHT";

  return null;
}


// ==========================================================
// FIND PROJECTOR DISPLAY
// ==========================================================

async function getProjectorDisplay() {
  const displays = await chrome.system.display.getInfo();

  // Monitor 1 / projector is currently the primary display
  const primary = displays.find(display => display.isPrimary);

  return primary || displays[0];
}


// ==========================================================
// CLOSE OLD PRESENTATION WINDOW
// ==========================================================

async function closePresentationWindow(side) {
  const windowId =
    side === "LEFT"
      ? leftWindowId
      : rightWindowId;

  if (windowId === null) return;

  try {
    await chrome.windows.remove(windowId);
  } catch {
    // Window may already have been closed.
  }

  if (side === "LEFT") {
    leftWindowId = null;
  } else {
    rightWindowId = null;
  }
}


// ==========================================================
// POSITION PRESENTATION WINDOW
// ==========================================================

async function positionWindow(windowId, side) {
  const display = await getProjectorDisplay();

  // Use the entire physical display.
  const area = display.bounds;

  const halfWidth = Math.floor(area.width / 2);

  let left;
  let width;

  if (side === "LEFT") {
    left = area.left;
    width = halfWidth;
  } else {
    left = area.left + halfWidth;
    width = area.width - halfWidth;
  }

  try {
    await chrome.windows.update(windowId, {
      state: "normal",
      left: left,
      top: area.top,
      width: width,
      height: area.height
    });
  } catch (error) {
    console.error(`Could not position ${side} window:`, error);
  }
}


// ==========================================================
// SET PRESENTATION ZOOM
// ==========================================================

async function setPresentationZoom(tabId) {
  try {
    await chrome.tabs.setZoom(tabId, PRESENTATION_ZOOM);
  } catch (error) {
    console.error("Could not set presentation zoom:", error);
  }
}


// ==========================================================
// SEPARATE LEFT / RIGHT TAB
// ==========================================================

async function separatePresentationTab(tab) {
  const side = getSide(tab);

  if (!side) return;
  if (!isTechSmartTab(tab)) return;

  const currentPresentationWindow =
    side === "LEFT"
      ? leftWindowId
      : rightWindowId;

  // If this tab is already in the correct presentation
  // window, don't process it again.
  if (tab.windowId === currentPresentationWindow) {
    return;
  }

  // Close the previous presentation window on this side.
  await closePresentationWindow(side);

  /*
    Move the existing TechSmart tab into a standalone popup.

    Popup windows remove:
    - tab bar
    - address bar
    - bookmarks bar
    - normal Chrome navigation
  */
  let newWindow;

  try {
    newWindow = await chrome.windows.create({
      tabId: tab.id,
      type: "popup",
      focused: false
    });
  } catch (error) {
    console.error(`Could not create ${side} popup:`, error);
    return;
  }

  if (!newWindow || newWindow.id === undefined) {
    console.error(`Could not create ${side} window.`);
    return;
  }

  // Remember which window belongs to which side.
  if (side === "LEFT") {
    leftWindowId = newWindow.id;
  } else {
    rightWindowId = newWindow.id;
  }

  // First position the window exactly.
  await positionWindow(newWindow.id, side);

  // Then zoom the actual TechSmart page to 90%.
  await setPresentationZoom(tab.id);

  /*
    Position it one more time after Chrome has finished
    converting the tab into a popup.

    This helps prevent Chrome from changing the dimensions
    while the popup is settling.
  */
  setTimeout(async () => {
    await positionWindow(newWindow.id, side);
  }, 250);

  /*
    Bring the newly-created presentation window forward
    after everything has settled.
  */
  setTimeout(async () => {
    try {
      await chrome.windows.update(newWindow.id, {
        focused: true
      });
    } catch {
      // Window may have been closed already.
    }
  }, 500);
}


// ==========================================================
// INSPECT NEW TAB
// ==========================================================

async function inspectTab(tabId) {
  let tab;

  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return;
  }

  await separatePresentationTab(tab);
}


// ==========================================================
// WATCH FOR TECHSMART CREATING LEFT / RIGHT
// ==========================================================

chrome.tabs.onCreated.addListener(tab => {
  /*
    TechSmart may create the tab before its final title
    has appeared, so give it a moment.
  */
  setTimeout(() => {
    inspectTab(tab.id);
  }, 400);
});


chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  /*
    Check again whenever the title, URL, or loading
    state changes.
  */
  if (
    changeInfo.title !== undefined ||
    changeInfo.status === "complete" ||
    changeInfo.url !== undefined
  ) {
    separatePresentationTab(tab);
  }
});


// ==========================================================
// CLEAN UP WINDOW IDs
// ==========================================================

chrome.windows.onRemoved.addListener(windowId => {
  if (windowId === leftWindowId) {
    leftWindowId = null;
  }

  if (windowId === rightWindowId) {
    rightWindowId = null;
  }
});


console.log("TechSmart Presenter loaded.");