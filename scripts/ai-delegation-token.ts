/**
 * Genera un token de delegación de prueba para probar los workflows de n8n a mano
 * (ejecutar un sub-workflow desde el editor, o llamar a Express con curl).
 *
 *   npm run ai:token -- <idAdministrador> [idConversacion=1] [minutos=10]
 *
 * El token solo sirve para actuar como ese administrador, con sus permisos vigentes, durante unos minutos.
 * No lo compartas ni lo guardes: caduca solo.
 */
import 'dotenv/config';
import { n8nConfig } from '../src/config/n8n.js';
import { issueDelegation } from '../src/modules/ai-delegation.js';

const [adminArg, conversationArg = '1', minutesArg = '10'] = process.argv.slice(2);
const administratorId = Number(adminArg);
const conversationId = Number(conversationArg);
const minutes = Math.min(60, Math.max(1, Number(minutesArg) || 10));

if (!Number.isInteger(administratorId) || administratorId < 1 || !Number.isInteger(conversationId) || conversationId < 1) {
  console.error('Uso: npm run ai:token -- <idAdministrador> [idConversacion=1] [minutos=10]');
  process.exit(1);
}
if (!n8nConfig.serviceSecret) {
  console.error('Falta N8N_SERVICE_SECRET en el .env (mínimo 32 caracteres).');
  process.exit(1);
}

const token = issueDelegation(administratorId, conversationId, minutes * 60);
console.log(`\nToken de delegación (válido ${minutes} min) para el administrador ${administratorId}:\n\n${token}\n`);
console.log('Entradas de ejemplo para ejecutar el workflow 02 desde el editor de n8n:');
console.log(JSON.stringify({ operation: 'buscar_libros', query: 'programación', availability: 'available', apiBaseUrl: n8nConfig.apiBaseUrl, delegationToken: token }, null, 2));
console.log('\nPrueba rápida con curl (reemplaza <SECRETO> por N8N_SERVICE_SECRET):');
console.log(`curl -H "X-Service-Token: <SECRETO>" -H "X-Delegation-Token: ${token}" "${n8nConfig.apiBaseUrl}/ai-service/books/search?query=programacion"\n`);
