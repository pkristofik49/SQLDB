import oracledb from 'oracledb';

export async function connectOracle(profile, password, driver = oracledb) {
  // Each connection has its own process, so Thin and Thick profiles can coexist.
  if (profile.oracleMode === 'thick') {
    const options = {};
    if (profile.oracleClientLibDir) options.libDir = profile.oracleClientLibDir;
    try { driver.initOracleClient(options); }
    catch (error) {
      throw new Error(`Oracle Client se nepodařilo načíst. Ověřte cestu ke knihovnám a shodnou architekturu Node.js a Oracle Clientu. ${error.message}`);
    }
  }
  const host = profile.host.includes(':') && !profile.host.startsWith('[') ? `[${profile.host}]` : profile.host;
  try {
    return await driver.getConnection({
      user:profile.username, password,
      connectString:`${profile.ssl ? 'tcps' : 'tcp'}://${host}:${profile.port}/${profile.database}?connect_timeout=10`,
    });
  } catch (error) {
    if (error.code === 'NJS-116' || error.message?.startsWith('NJS-116:')) {
      throw new Error(`${error.message}\nV nastavení připojení vyberte režim Oracle Thick a zadejte cestu k nainstalovanému Oracle Clientu. Heslo ani účet v databázi není nutné měnit.`);
    }
    throw error;
  }
}
