
# Instrucciones del proyecto Biblioteca-digital

## Descripción
Sistema de biblioteca digital desarrollado con Express y TypeScript.

## Arquitectura
- Express como backend y fullstack.
- TypeScript.
- MySQL 8.4.
- Drizzle ORM.
- Docker Compose.
- n8n para automatizaciones y workflows.
- Ollama para modelos locales cuando corresponda.
- Claude Code como agente de desarrollo.

## Reglas obligatorias
1. No utilizar Angular ni React.
2. No cambiar la arquitectura existente sin autorización.
3. Mantener TypeScript en todo el proyecto.
4. Respetar la estructura actual de carpetas.
5. Utilizar Drizzle ORM para las operaciones de base de datos.
6. No eliminar funcionalidades existentes.
7. No modificar archivos .env ni credenciales sin autorización.
8. Mantener compatibilidad con Docker Compose.
9. Validar los cambios con TypeScript y las pruebas disponibles.
10. Documentar los cambios realizados.

## Forma de trabajar
Antes de implementar una funcionalidad:
1. Analizar la estructura del proyecto.
2. Revisar los archivos relacionados.
3. Identificar dependencias y posibles conflictos.
4. Presentar un plan de implementación.
5. Implementar los cambios.
6. Ejecutar pruebas.
7. Informar archivos modificados y agregados.

## Reglas de desarrollo
- Evitar código duplicado.
- Separar responsabilidades por módulos.
- Mantener validaciones de entrada.
- Manejar errores correctamente.
- Respetar autenticación y autorización.
- No inventar tablas, columnas o endpoints sin revisar primero el esquema existente.

