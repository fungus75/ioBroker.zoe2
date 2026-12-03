"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ControllerSetup = void 0;
// Add debug logging for tests
const debug_1 = __importDefault(require("debug"));
const fs_extra_1 = require("fs-extra");
const node_net_1 = require("node:net");
const path = __importStar(require("node:path"));
const adapterTools_1 = require("../../../lib/adapterTools");
const executeCommand_1 = require("../../../lib/executeCommand");
const tools_1 = require("./tools");
const ports_1 = require("./ports");
const debug = (0, debug_1.default)('testing:integration:ControllerSetup');
class ControllerSetup {
    adapterDir;
    testDir;
    constructor(adapterDir, testDir) {
        this.adapterDir = adapterDir;
        this.testDir = testDir;
        debug('Creating ControllerSetup...');
        this.adapterName = (0, adapterTools_1.getAdapterName)(this.adapterDir);
        this.appName = (0, adapterTools_1.getAppName)(this.adapterDir);
        this.testAdapterDir = (0, tools_1.getTestAdapterDir)(this.adapterDir, this.testDir);
        this.testControllerDir = (0, tools_1.getTestControllerDir)(this.appName, this.testDir);
        this.testDataDir = (0, tools_1.getTestDataDir)(this.appName, this.testDir);
        debug(`  directories:`);
        debug(`    controller: ${this.testControllerDir}`);
        debug(`    adapter:    ${this.testAdapterDir}`);
        debug(`    data:       ${this.testDataDir}`);
        debug(`  appName:      ${this.appName}`);
        debug(`  adapterName:  ${this.adapterName}`);
    }
    appName;
    adapterName;
    testAdapterDir;
    testControllerDir;
    testDataDir;
    /**
     * Returns the path of the file that stores which JS-Controller version is installed in the test directory
     */
    getControllerVersionFilePath() {
        return path.join(this.testDir, '.controller-version');
    }
    /**
     * Reads which JS-Controller version was installed in the test directory during the previous run.
     * Returns `null` if this is unknown.
     */
    async getInstalledControllerVersion() {
        const versionFilePath = this.getControllerVersionFilePath();
        try {
            if (!(await (0, fs_extra_1.pathExists)(versionFilePath))) {
                return null;
            }
            const version = await (0, fs_extra_1.readFile)(versionFilePath, 'utf8');
            return version.trim() || null;
        }
        catch (e) {
            debug(`Could not read the installed JS-Controller version: ${e}`);
            return null;
        }
    }
    /**
     * Remembers which JS-Controller version is installed in the test directory
     */
    async saveInstalledControllerVersion(controllerVersion) {
        try {
            await (0, fs_extra_1.writeFile)(this.getControllerVersionFilePath(), controllerVersion, 'utf8');
        }
        catch (e) {
            debug(`Could not save the installed JS-Controller version: ${e}`);
        }
    }
    /**
     * Removes the installed dependencies and the data directory from the test directory.
     * This is necessary when switching JS-Controller versions, so no stale files and states are left behind.
     */
    async clearTestDir() {
        debug('Clearing the test directory...');
        await (0, fs_extra_1.emptyDir)(path.join(this.testDir, 'node_modules'));
        await (0, fs_extra_1.emptyDir)(this.testDataDir);
        await this.clearLogDir();
        debug('  => done!');
    }
    /**
     * Creates the contents of the package.json in the test directory
     *
     * @param controllerVersion The version (or dist-tag) of JS-Controller to install
     */
    createTestDirPackageJson(controllerVersion) {
        return {
            name: path.basename(this.testDir),
            version: '1.0.0',
            main: 'index.js',
            scripts: {
                test: 'echo "Error: no test specified" && exit 1',
            },
            keywords: [],
            author: '',
            license: 'ISC',
            dependencies: {
                [`${this.appName}.js-controller`]: controllerVersion,
                // tsx is needed to run TypeScript adapters
                tsx: '^4.20.0',
            },
            // npm >= 12 blocks dependency install scripts by default:
            // - js-controller < 8 runs "setup first" in its install script (>= 8 has none, `prepareTestDir` calls it)
            // - esbuild (used by tsx) downloads its binary
            allowScripts: {
                [`${this.appName}.js-controller`]: true,
                esbuild: true,
            },
            description: '',
        };
    }
    async prepareTestDir(controllerVersion) {
        const nodeMajorVersion = parseInt(process.versions.node.split('.')[0], 10);
        // js-controller 7.2.3 dropped support for Node.js 18 and 20. If no specific
        // version was requested, and we are running on such a Node.js version, pin
        // js-controller to the last version that still supports it.
        if (!controllerVersion) {
            controllerVersion = nodeMajorVersion <= 20 ? '7.2.2' : 'dev';
        }
        debug(`Preparing the test directory. JS-Controller version: "${controllerVersion}"...`);
        // Make sure the test dir exists
        await (0, fs_extra_1.ensureDir)(this.testDir);
        // If the test directory was previously used with a different JS-Controller version,
        // remove the installed files and the data directory, so no stale state is left behind
        const installedControllerVersion = await this.getInstalledControllerVersion();
        if (installedControllerVersion && installedControllerVersion !== controllerVersion) {
            debug(`JS-Controller version changed from "${installedControllerVersion}" to "${controllerVersion}", cleaning up...`);
            await this.clearTestDir();
        }
        // Write the package.json
        const packageJson = this.createTestDirPackageJson(controllerVersion);
        await (0, fs_extra_1.writeJSON)(path.join(this.testDir, 'package.json'), packageJson, {
            spaces: 2,
        });
        // Delete a possible package-lock.json as it can mess with future installations
        const pckLockPath = path.join(this.testDir, 'package-lock.json');
        if (await (0, fs_extra_1.pathExists)(pckLockPath)) {
            await (0, fs_extra_1.unlink)(pckLockPath);
        }
        // Set the engineStrict flag on new Node.js versions to be in line with newer ioBroker installations
        if (nodeMajorVersion >= 10) {
            await (0, fs_extra_1.writeFile)(path.join(this.testDir, '.npmrc'), 'engine-strict=true', 'utf8');
        }
        // Remember if JS-Controller is installed already. If so, we need to call `setup first` afterwards
        const wasJsControllerInstalled = await this.isJsControllerInstalled();
        // Defer to npm to install the controller (if it wasn't already)
        debug('(Re-)installing JS Controller...');
        await (0, executeCommand_1.executeCommand)('npm', ['i', '--omit=dev'], {
            cwd: this.testDir,
            stderr: 'pipe',
        });
        // Prepare/clean the databases and config, or create them if the installation did not
        if (await this.needsSetupFirst(wasJsControllerInstalled)) {
            await this.setupJsController();
        }
        // Remember which version is installed now, so we can detect a version change on the next run
        await this.saveInstalledControllerVersion(controllerVersion);
        debug('  => done!');
    }
    /**
     * Tests if `setup first` has to be called after `npm i`: always for an installation that existed already, to clean
     * its databases and config. For a new one only if the installation did not create the config: js-controller >= 8
     * has no install script any more (it runs `setup first` on its first start, but the tests never start the
     * controller), and older ones only run it if npm allows it.
     *
     * @param wasJsControllerInstalled If JS-Controller was installed before `npm i`
     */
    async needsSetupFirst(wasJsControllerInstalled) {
        if (wasJsControllerInstalled) {
            return true;
        }
        const hasConfig = await (0, fs_extra_1.pathExists)(path.join(this.testDataDir, `${this.appName}.json`));
        debug(`Config of JS-Controller created by the installation: ${hasConfig}`);
        return !hasConfig;
    }
    /**
     * Tests if JS-Controller is already installed
     */
    async isJsControllerInstalled() {
        debug('Testing if JS-Controller is installed...');
        // We expect js-controller to be installed if the dir in <testDir>/node_modules and the data directory exist
        const isInstalled = (await (0, fs_extra_1.pathExists)(this.testControllerDir)) && (await (0, fs_extra_1.pathExists)(this.testDataDir));
        debug(`  => ${isInstalled}`);
        return isInstalled;
    }
    /**
     * Tests if an instance of JS-Controller is already running by attempting to connect to the Objects DB
     */
    isJsControllerRunning() {
        debug('Testing if JS-Controller is running...');
        return new Promise(resolve => {
            const client = new node_net_1.Socket();
            const timeout = setTimeout(() => {
                // Assume the connection failed after 1 s
                client.destroy();
                debug(`  => false`);
                resolve(false);
            }, 1000);
            // Try to connect to an existing ObjectsDB
            client
                .connect({
                port: 9000,
                host: '127.0.0.1',
            })
                .on('connect', () => {
                // The connection succeeded
                client.destroy();
                debug(`  => true`);
                clearTimeout(timeout);
                resolve(true);
            })
                .on('error', () => {
                client.destroy();
                debug(`  => false`);
                clearTimeout(timeout);
                resolve(false);
            });
        });
    }
    // /**
    //  * Installs a new instance of JS-Controller into the test directory
    //  * @param appName The branded name of "iobroker"
    //  * @param testDir The directory the integration tests are executed in
    //  */
    // public async installJsController(): Promise<void> {
    // 	debug("Installing newest JS-Controller from github...");
    // 	// First npm install the JS-Controller into the correct directory
    // 	const installUrl = `${this.appName}/${this.appName}.js-controller`;
    // 	const installResult = await executeCommand(
    // 		"npm",
    // 		["i", installUrl, "--save"],
    // 		{
    // 			cwd: this.testDir,
    // 		},
    // 	);
    // 	if (installResult.exitCode !== 0)
    // 		throw new Error("JS-Controller could not be installed!");
    // 	debug("  => done!");
    // }
    /**
     * Sets up an existing JS-Controller instance for testing by executing "iobroker setup first"
     */
    async setupJsController() {
        debug('Initializing JS-Controller installation...');
        // Stop the controller before calling setup first
        await (0, executeCommand_1.executeCommand)('node', [`${this.appName}.js`, 'stop'], {
            cwd: this.testControllerDir,
            stdout: 'ignore',
            stderr: 'pipe',
        });
        const setupResult = await (0, executeCommand_1.executeCommand)('node', [`${this.appName}.js`, 'setup', 'first', '--console'], {
            cwd: this.testControllerDir,
            stdout: 'ignore',
            stderr: 'pipe',
        });
        if (setupResult.exitCode !== 0) {
            const errorMessage = setupResult.stderr
                ? `${this.appName} setup first failed!\nstderr: ${setupResult.stderr}`
                : `${this.appName} setup first failed!`;
            throw new Error(errorMessage);
        }
        debug('  => done!');
    }
    /**
     * Changes the objects and states db to use alternative ports
     *
     * @param dbConnection The DB connection whose system config is changed
     * @param options Further options, e.g. the ports to move the DBs to
     */
    setupSystemConfig(dbConnection, options = {}) {
        const ports = options.ports ?? ports_1.DEFAULT_TEST_PORTS;
        // Keep this line verbatim: the ioBroker repochecker expects it in the adapter-tests job log (W3053).
        debug(`Moving databases to different ports...`);
        debug(`  => objects ${ports.objects}, states ${ports.states}`);
        const systemConfig = dbConnection.getSystemConfig();
        systemConfig.objects.port = ports.objects;
        systemConfig.states.port = ports.states;
        dbConnection.setSystemConfig(systemConfig);
        debug('  => done!');
    }
    /**
     * Clears the log dir for integration tests (and creates it if it doesn't exist)
     */
    clearLogDir() {
        debug('Cleaning log directory...');
        return (0, fs_extra_1.emptyDir)((0, tools_1.getTestLogDir)(this.appName, this.testDir));
    }
    /**
     * Clears the sqlite DB dir for integration tests (and creates it if it doesn't exist)
     */
    clearDBDir() {
        debug('Cleaning SQLite directory...');
        return (0, fs_extra_1.emptyDir)((0, tools_1.getTestDBDir)(this.appName, this.testDir));
    }
    /**
     * Disables all admin instances in the objects DB
     */
    async disableAdminInstances(dbConnection) {
        debug('Disabling admin instances...');
        const instanceObjects = await dbConnection.getObjectViewAsync('system', 'instance', {
            startkey: 'system.adapter.admin.',
            endkey: 'system.adapter.admin.\u9999',
        });
        for (const { id, value: obj } of instanceObjects.rows) {
            if (obj && obj.common) {
                obj.common.enabled = false;
                await dbConnection.setObject(id, obj);
            }
        }
        debug('  => done!');
    }
    /**
     * Disables diagnostic data reporting of the test installation (`system.config.common.diag = 'none'`),
     * like `@iobroker/dev-server` and `@iobroker/legacy-testing` do for their instances.
     * `@iobroker/plugin-sentry` then stays inactive, so errors raised during a local test run
     * are not reported to the adapter's Sentry project. On CI systems the plugin already switches itself off (`CI`).
     *
     * @param dbConnection The DB connection whose system config object is changed
     */
    async disableDiagnosticReporting(dbConnection) {
        debug('Disabling diagnostic data reporting...');
        let systemConfig;
        try {
            systemConfig = await dbConnection.getObject('system.config');
        }
        catch (e) {
            // A system config that cannot even be read must not abort the whole test preparation.
            // The sentry plugin treats this case as "reporting disabled" anyways.
            debug(`  => could not read the system config: ${e}`);
            return;
        }
        if (systemConfig?.common && systemConfig.common.diag !== 'none') {
            systemConfig.common.diag = 'none';
            await dbConnection.setObject('system.config', systemConfig);
        }
        debug('  => done!');
    }
}
exports.ControllerSetup = ControllerSetup;
