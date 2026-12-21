// One local browser session. A new process cannot recover previous credentials.
const crypto = require('node:crypto');
const fs = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {pathToFileURL} = require('node:url');
module.exports = async function session(path, openBrowser) {
  const {createChatGPT} = await import(pathToFileURL(path));
  const storageDir = fs.mkdtempSync(join(tmpdir(), 'molecule-chat-'));
  process.on('exit', () => fs.rmSync(storageDir, {recursive:true, force:true}));
  const key = crypto.randomBytes(32);
  return createChatGPT({
    appName:'Molecule Viewer', appId:'molecule-viewer', redirectPort:0, storageDir, openBrowser,
    credentialEncryption:{
      id:'session-v1', isAvailable:()=>true,
      encrypt(text) {
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        const data = Buffer.concat([cipher.update(text,'utf8'), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), data]);
      },
      decrypt(bytes) {
        const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.slice(0,12));
        cipher.setAuthTag(bytes.slice(12,28));
        return Buffer.concat([cipher.update(bytes.slice(28)), cipher.final()]).toString();
      }
    }
  });
};
