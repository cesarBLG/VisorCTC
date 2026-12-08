// ---- Usuarios y sesiones ----
// Registered users live in a text file, one per line:
//   nombre:Rol:salt:hash
// Rol is Supervisor, Operador or Espectador; salt and hash are hex, the hash
// being scrypt(password, salt). Empty lines and lines starting with "#" are
// ignored. The file is read on every login and connection, so changes apply
// without restarting the server. Manage it with the CLI at the end of this
// file (node usuarios.js ...).
//
// Sessions are signed cookies (HMAC with a secret kept in a key file), so they
// survive server restarts. A session is bound to the user's password hash:
// changing the password (or deleting the user) ends its sessions.

import crypto from "crypto";
import fs from "fs";
import path from "path";
import readline from "readline";
import { fileURLToPath } from "url";

export const ROLES = ["Supervisor", "Operador", "Espectador"];
// Roles that may take zonas and send commands.
export const puedeOperar = (usuario) => usuario?.rol === "Supervisor" || usuario?.rol === "Operador";

const NOMBRE_RE = /^[A-Za-z0-9_.-]+$/;
const SCRYPT_KEYLEN = 64;
export const COOKIE = "visorctc_sesion";
export const DURACION_SESION = 12 * 3600 * 1000; // ms

const scrypt = (password, salt) =>
  new Promise((resolve, reject) =>
    crypto.scrypt(String(password), salt, SCRYPT_KEYLEN, (err, key) => (err ? reject(err) : resolve(key))));

// Users of the file: nombre -> { nombre, rol, salt, hash }. A missing file
// means no registered users.
export function leerUsuarios(fichero) {
  const usuarios = new Map();
  let texto;
  try {
    texto = fs.readFileSync(fichero, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`❌ Could not read users file ${fichero}:`, err.message);
    return usuarios;
  }
  texto.split(/\r?\n/).forEach((linea, i) => {
    linea = linea.trim();
    if (!linea || linea.startsWith("#")) return;
    const [nombre, rol, salt, hash] = linea.split(":");
    if (!NOMBRE_RE.test(nombre ?? "") || !ROLES.includes(rol) || !/^[0-9a-f]+$/i.test(salt ?? "") || !/^[0-9a-f]+$/i.test(hash ?? "")) {
      console.error(`❌ ${fichero}:${i + 1}: invalid user line`);
      return;
    }
    usuarios.set(nombre, { nombre, rol, salt, hash });
  });
  return usuarios;
}

function escribirUsuarios(fichero, usuarios) {
  const lineas = ["# VisorCTC users: nombre:Rol:salt:hash (scrypt). Manage with: node usuarios.js"];
  for (const u of usuarios.values()) lineas.push([u.nombre, u.rol, u.salt, u.hash].join(":"));
  fs.mkdirSync(path.dirname(path.resolve(fichero)), { recursive: true });
  fs.writeFileSync(fichero, lineas.join("\n") + "\n", { mode: 0o600 });
}

async function nuevoHash(password) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString("hex"), hash: (await scrypt(password, salt)).toString("hex") };
}

// Errors meant for the person who asked (bad name, existing user...).
export class ErrorUsuario extends Error {}

// Adds a user (crear) or changes its role and password; returns the stored
// user. The password is hashed before reading the file, so the read-modify-write
// of the file does not interleave with other changes.
export async function guardarUsuario(fichero, nombre, rol, password, { crear = false } = {}) {
  if (!NOMBRE_RE.test(nombre ?? "")) throw new ErrorUsuario("Nombre de usuario no válido (letras, dígitos, '_', '-', '.')");
  if (!ROLES.includes(rol)) throw new ErrorUsuario(`Rol no válido: use ${ROLES.join(", ")}`);
  if (typeof password !== "string" || !password) throw new ErrorUsuario("La contraseña no puede estar vacía");
  const u = { nombre, rol, ...(await nuevoHash(password)) };
  const usuarios = leerUsuarios(fichero);
  if (crear && usuarios.has(nombre)) throw new ErrorUsuario(`Ya existe el usuario ${nombre}`);
  usuarios.set(nombre, u);
  escribirUsuarios(fichero, usuarios);
  return u;
}

// Deletes a user; returns it, or null if it did not exist.
export function borrarUsuario(fichero, nombre) {
  const usuarios = leerUsuarios(fichero);
  const u = usuarios.get(nombre);
  if (!u) return null;
  usuarios.delete(nombre);
  escribirUsuarios(fichero, usuarios);
  return u;
}

// The user if the password is right, otherwise null.
export async function verificar(fichero, nombre, password) {
  const u = leerUsuarios(fichero).get(String(nombre ?? ""));
  // Hash even for unknown users, so the answer time does not reveal them.
  const salt = u ? Buffer.from(u.salt, "hex") : Buffer.alloc(16);
  const calculado = await scrypt(password ?? "", salt);
  if (!u) return null;
  const guardado = Buffer.from(u.hash, "hex");
  return guardado.length === calculado.length && crypto.timingSafeEqual(guardado, calculado) ? u : null;
}

// ---- Signed session tokens ----
// Token: base64url(nombre) "." expiry (ms) "." HMAC(secret, nombre|expiry|hash).
export class Sesiones {
  constructor(ficheroUsuarios, ficheroClave) {
    this.ficheroUsuarios = ficheroUsuarios;
    this.clave = Sesiones.cargarClave(ficheroClave);
  }

  static cargarClave(fichero) {
    try {
      const clave = fs.readFileSync(fichero, "utf8").trim();
      if (clave.length >= 32) return clave;
    } catch {
      // Missing: create it below.
    }
    const clave = crypto.randomBytes(32).toString("hex");
    try {
      fs.writeFileSync(fichero, clave + "\n", { mode: 0o600 });
      console.log(`🔑 Session key created at ${fichero}`);
    } catch (err) {
      console.warn(`⚠️ Could not save the session key at ${fichero} (${err.message}): sessions will end when the server restarts`);
    }
    return clave;
  }

  firma(nombre, expira, hash) {
    return crypto.createHmac("sha256", this.clave).update(`${nombre}|${expira}|${hash}`).digest("base64url");
  }

  crear(usuario) {
    const expira = Date.now() + DURACION_SESION;
    return `${Buffer.from(usuario.nombre).toString("base64url")}.${expira}.${this.firma(usuario.nombre, expira, usuario.hash)}`;
  }

  // The registered user of a valid token, or null.
  usuario(token) {
    const [n, expira, firma] = String(token ?? "").split(".");
    if (!n || !expira || !firma || !(Number(expira) > Date.now())) return null;
    const nombre = Buffer.from(n, "base64url").toString();
    const u = leerUsuarios(this.ficheroUsuarios).get(nombre);
    if (!u) return null;
    const esperada = Buffer.from(this.firma(nombre, expira, u.hash));
    const recibida = Buffer.from(firma);
    return esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida) ? u : null;
  }
}

export function leerCookie(cabecera, nombre) {
  for (const parte of String(cabecera ?? "").split(";")) {
    const sep = parte.indexOf("=");
    if (sep > 0 && parte.slice(0, sep).trim() === nombre) {
      try {
        return decodeURIComponent(parte.slice(sep + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

// ---- CLI ----
//   node usuarios.js alta <usuario> <Supervisor|Operador|Espectador> [fichero]
//   node usuarios.js baja <usuario> [fichero]
//   node usuarios.js lista [fichero]
// The password is asked for (hidden) or read from standard input.
const FICHERO_DEFECTO = "config/usuarios.txt";

function preguntar(texto) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    if (process.stdin.isTTY) {
      process.stdout.write(texto);
      rl._writeToOutput = () => {}; // hide the typed password
    }
    rl.question(process.stdin.isTTY ? "" : texto, (respuesta) => {
      if (process.stdin.isTTY) process.stdout.write("\n");
      rl.close();
      resolve(respuesta);
    });
  });
}

async function cli([orden, ...args]) {
  if (orden === "alta") {
    const [nombre, rol, fichero = FICHERO_DEFECTO] = args;
    if (!NOMBRE_RE.test(nombre ?? "")) throw new Error("Nombre de usuario no válido (letras, dígitos, '_', '-', '.')");
    if (!ROLES.includes(rol)) throw new Error(`Rol no válido: use ${ROLES.join(", ")}`);
    const password = await preguntar("Contraseña: ");
    if (!password) throw new Error("La contraseña no puede estar vacía");
    if (process.stdin.isTTY && (await preguntar("Repita la contraseña: ")) !== password) {
      throw new Error("Las contraseñas no coinciden");
    }
    const existia = leerUsuarios(fichero).has(nombre);
    await guardarUsuario(fichero, nombre, rol, password);
    console.log(`Usuario ${nombre} (${rol}) ${existia ? "modificado" : "añadido"} en ${fichero}`);
  } else if (orden === "baja") {
    const [nombre, fichero = FICHERO_DEFECTO] = args;
    if (!borrarUsuario(fichero, nombre)) throw new Error(`No existe el usuario ${nombre}`);
    console.log(`Usuario ${nombre} eliminado de ${fichero}`);
  } else if (orden === "lista") {
    const [fichero = FICHERO_DEFECTO] = args;
    for (const u of leerUsuarios(fichero).values()) console.log(`${u.nombre}\t${u.rol}`);
  } else {
    console.log("Uso:\n" +
      "  node usuarios.js alta <usuario> <Supervisor|Operador|Espectador> [fichero]\n" +
      "  node usuarios.js baja <usuario> [fichero]\n" +
      "  node usuarios.js lista [fichero]\n" +
      `Fichero por defecto: ${FICHERO_DEFECTO}`);
    process.exitCode = orden ? 1 : 0;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((err) => {
    console.error(`❌ ${err.message}`);
    process.exitCode = 1;
  });
}
