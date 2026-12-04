import 'dotenv/config';
import bcrypt from 'bcrypt';
import { mysqlPool } from '../src/config/database.js';

async function main(): Promise<void> {
  const [firstName, lastName, email, password] = process.argv.slice(2);
  if (!firstName || !lastName || !email || !password || password.length < 12) {
    console.error('Uso: npm run admin:create -- "Nombre" "Apellido" correo@ejemplo.com "ContraseñaDe12+"');
    process.exitCode = 1;
    return;
  }
  const connection = await mysqlPool.getConnection();
  try {
    await connection.beginTransaction();
    const [roles] = await connection.execute("SELECT id FROM roles WHERE code='administrador' AND is_active=1 LIMIT 1");
    const role = (roles as Array<{ id: number }>)[0];
    if (!role) throw new Error('No existe el rol administrador. Ejecuta npm run db:seed primero.');
    const [existing] = await connection.execute('SELECT id FROM administrators WHERE email=?', [email.toLowerCase()]);
    if ((existing as unknown[]).length) throw new Error('Ya existe un administrador con ese correo.');
    const hash = await bcrypt.hash(password, 12);
    const [result] = await connection.execute('INSERT INTO administrators(first_name,last_name,email,password_hash,status) VALUES(?,?,?,?,\'active\')', [firstName, lastName, email.toLowerCase(), hash]);
    const id = (result as { insertId: number }).insertId;
    await connection.execute('INSERT INTO administrator_roles(administrator_id,role_id) VALUES(?,?)', [id, role.id]);
    await connection.commit();
    console.info(`Administrador creado correctamente. ID: ${id}`);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await mysqlPool.end();
  }
}

void main().catch((error: unknown) => {
  console.error('No se pudo crear el administrador:', error);
  process.exitCode = 1;
  void mysqlPool.end();
});
