const { app, BrowserWindow } = require('electron');
const path = require('path');

// Start the backend server
require('./server.js');

let mainWindow;

// Disable GPU disk cache to prevent "Unable to move the cache: Access is denied" errors
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-http-cache');

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 860,
        title: 'AI Video Agent',
        icon: path.join(__dirname, 'public', 'logo.png'),
        autoHideMenuBar: true,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    // Load the local server
    mainWindow.loadURL('http://localhost:8085');

    mainWindow.on('closed', function () {
        mainWindow = null;
    });
}

app.whenReady().then(() => {
    createWindow();

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});
