/**
 * Definición declarativa de las interfaces administrativas (Etapa 6).
 *
 * Cada módulo describe su listado, filtros, formulario, detalle y acciones. El servidor
 * (web.routes.ts) la usa para comprobar permisos y renderizar las plantillas EJS
 * `admin/crud/*`; el navegador (crud.js) la recibe como JSON y construye la interfaz
 * consumiendo la API REST. No contiene lógica de negocio: las reglas viven en la API.
 */

export type ColumnType = 'text' | 'status' | 'date' | 'datetime' | 'money' | 'number' | 'boolean' | 'cover' | 'ratio' | 'truncate';

export interface Column {
  key: string; label: string; type?: ColumnType;
  /** Plantilla de enlace, p. ej. '/admin/books/{id}'. */
  href?: string;
  /** Une varias claves del registro, p. ej. ['first_name', 'last_name']. */
  join?: string[];
  /** Para type 'ratio': clave del denominador (key / total). */
  total?: string;
  /** Si el registro tiene esta clave verdadera, el estado se muestra como "overdue". */
  overdueKey?: string;
}

export interface Option { value: string; label: string }
export interface Lookup { endpoint: string; label: string; path?: string }

export interface Filter {
  name: string; label: string; type: 'select' | 'date' | 'lookup';
  options?: Option[]; lookup?: Lookup;
  /** Opciones cargadas de un endpoint: path indica la propiedad con la lista. */
  source?: { endpoint: string; path: string; value?: string; label?: string };
}

export interface Field {
  name: string; label: string;
  type: 'text' | 'email' | 'tel' | 'url' | 'number' | 'textarea' | 'select' | 'lookup' | 'lookup-multi' | 'date' | 'password' | 'readonly';
  required?: boolean; maxLength?: number; min?: number; max?: number; step?: number;
  placeholder?: string; help?: string; options?: Option[];
  /** Selector con búsqueda remota (lookup / lookup-multi) o lista cargada (select). */
  lookup?: Lookup;
  /** Clave del registro con el valor inicial (por defecto, name en snake_case). */
  valueKey?: string; numeric?: boolean;
  only?: 'create' | 'edit';
  /** Parámetro de la URL que rellena el campo al crear. */
  prefillQuery?: string;
  /** Valor inicial; admite plantillas del registro, p. ej. '{balance}'. */
  default?: string;
  col?: 6 | 12;
}

export interface Action {
  label: string; permission?: string;
  kind: 'link' | 'request' | 'form';
  href?: string;
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE'; url?: string; body?: Record<string, unknown>;
  confirm?: string; danger?: boolean; primary?: boolean;
  title?: string; fields?: Field[]; submitLabel?: string;
  /** Datos fijos adicionales del cuerpo; admiten plantillas del registro. */
  extraBody?: Record<string, string>;
  /** Mostrar solo cuando record[field] está en la lista. */
  when?: { field: string; in: Array<string | number | boolean> };
  /** Destino tras ejecutar: URL, o 'reload' (por defecto) / 'back'. */
  redirect?: string;
}

export interface DetailField { label: string; key?: string; type?: ColumnType | 'longtext' | 'json' | 'link'; join?: string[]; href?: string }
export interface Related {
  title: string; description?: string;
  /** Endpoint con {id}; si falta se usa `inline`. */
  endpoint?: string; inline?: string;
  columns: Column[]; rowActions?: Action[]; empty: string;
  headerAction?: Action;
}

export interface ModuleConfig {
  key: string; title: string; singular: string; description: string; nav: string;
  endpoint: string; idKey?: string;
  permissions: { view: string; create?: string; update?: string };
  columns: Column[]; filters: Filter[]; searchPlaceholder: string;
  rowActions?: Action[]; headerActions?: Action[];
  createLabel?: string; createHref?: string;
  emptyTitle: string; emptyText: string;
  pageSize?: number;
  form?: { fields: Field[]; endpoint?: string; updateMethod?: 'PATCH' | 'PUT' };
  detail?: {
    endpoint?: string; title: string; subtitle?: string; image?: string;
    fields: DetailField[]; related?: Related[]; actions?: Action[]; statusKey?: string;
  };
}

const STATUS_CLIENT: Option[] = [{ value: 'active', label: 'Activo' }, { value: 'inactive', label: 'Inactivo' }, { value: 'blocked', label: 'Bloqueado' }];
const STATUS_COPY: Option[] = [{ value: 'available', label: 'Disponible' }, { value: 'on_loan', label: 'Prestado' }, { value: 'damaged', label: 'Dañado' }, { value: 'lost', label: 'Perdido' }, { value: 'maintenance', label: 'En mantenimiento' }];

const returnForm: Action = {
  label: 'Registrar devolución', kind: 'form', permission: 'returns.create', primary: true,
  method: 'POST', url: '/api/v1/loans/{loan_id}/returns', title: 'Registrar devolución', submitLabel: 'Registrar devolución',
  extraBody: { loanDetailId: '{id}' },
  when: { field: 'status', in: ['active', 'overdue'] },
  fields: [
    { name: 'copyCondition', label: 'Estado del ejemplar al devolverlo', type: 'select', required: true, default: 'good', options: [{ value: 'good', label: 'Buen estado' }, { value: 'damaged', label: 'Dañado' }, { value: 'lost', label: 'Perdido' }], help: 'Un ejemplar dañado o perdido no vuelve a quedar disponible.' },
    { name: 'observations', label: 'Observaciones', type: 'textarea', maxLength: 5000, placeholder: 'Detalles del estado del ejemplar (opcional)' }
  ]
};

export const modules: Record<string, ModuleConfig> = {
  books: {
    key: 'books', title: 'Libros', singular: 'libro', nav: 'books', description: 'Administra el catálogo bibliográfico de la biblioteca.',
    endpoint: '/api/v1/catalog/admin/books', permissions: { view: 'books.view', create: 'books.create', update: 'books.update' },
    searchPlaceholder: 'Buscar por título, ISBN, editorial o autor…', createLabel: 'Nuevo libro',
    emptyTitle: 'Aún no hay libros', emptyText: 'Registra el primer libro para comenzar a construir el catálogo.',
    columns: [
      { key: 'cover_url', label: '', type: 'cover' },
      { key: 'title', label: 'Título', href: '/admin/books/{id}' },
      { key: 'isbn', label: 'ISBN' }, { key: 'authors', label: 'Autores', type: 'truncate' }, { key: 'category', label: 'Categoría' },
      { key: 'available_copies', label: 'Disponibles', type: 'ratio', total: 'copies' },
      { key: 'status', label: 'Estado', type: 'status' }
    ],
    filters: [
      { name: 'categoryId', label: 'Categoría', type: 'select', source: { endpoint: '/api/v1/lookups/categories', path: 'items', value: 'id', label: 'name' } },
      { name: 'authorId', label: 'Autor', type: 'lookup', lookup: { endpoint: '/api/v1/lookups/authors', label: '{name}' } },
      { name: 'availability', label: 'Disponibilidad', type: 'select', options: [{ value: 'available', label: 'Con ejemplares disponibles' }, { value: 'unavailable', label: 'Sin ejemplares disponibles' }] },
      { name: 'status', label: 'Estado', type: 'select', options: [{ value: 'active', label: 'Activo' }, { value: 'inactive', label: 'Inactivo' }] }
    ],
    rowActions: [
      { label: 'Ver', kind: 'link', href: '/admin/books/{id}' },
      { label: 'Editar', kind: 'link', href: '/admin/books/{id}/edit', permission: 'books.update' }
    ],
    form: {
      fields: [
        { name: 'title', label: 'Título', type: 'text', required: true, maxLength: 255, col: 12 },
        { name: 'isbn', label: 'ISBN', type: 'text', maxLength: 20, placeholder: '978-…', help: 'Debe ser único en el catálogo.' },
        { name: 'categoryId', label: 'Categoría', type: 'select', numeric: true, lookup: { endpoint: '/api/v1/lookups/categories', label: '{name}' }, valueKey: 'category_id' },
        { name: 'authorIds', label: 'Autores', type: 'lookup-multi', lookup: { endpoint: '/api/v1/lookups/authors', label: '{name}' }, valueKey: 'authors_detail', col: 12, help: 'Busca por nombre. El primer autor se considera el principal.' },
        { name: 'publisher', label: 'Editorial', type: 'text', maxLength: 180 },
        { name: 'publicationYear', label: 'Año de publicación', type: 'number', min: 0, max: 9999, step: 1 },
        { name: 'language', label: 'Idioma', type: 'text', maxLength: 60 },
        { name: 'status', label: 'Estado', type: 'select', required: true, default: 'active', options: [{ value: 'active', label: 'Activo (visible en el catálogo)' }, { value: 'inactive', label: 'Inactivo' }] },
        { name: 'coverUrl', label: 'URL de la portada', type: 'url', maxLength: 1000, placeholder: 'https://…', col: 12 },
        { name: 'description', label: 'Descripción', type: 'textarea', maxLength: 10000, col: 12 }
      ]
    },
    detail: {
      title: '{title}', subtitle: '{authors}', image: 'cover_url', statusKey: 'status',
      fields: [
        { label: 'ISBN', key: 'isbn' }, { label: 'Categoría', key: 'category' }, { label: 'Editorial', key: 'publisher' },
        { label: 'Año de publicación', key: 'publication_year' }, { label: 'Idioma', key: 'language' },
        { label: 'Ejemplares', key: 'copies', type: 'number' }, { label: 'Disponibles', key: 'available_copies', type: 'number' }, { label: 'Prestados', key: 'on_loan_copies', type: 'number' },
        { label: 'Registrado', key: 'created_at', type: 'datetime' }, { label: 'Descripción', key: 'description', type: 'longtext' }
      ],
      related: [{
        title: 'Ejemplares', description: 'Copias físicas asociadas a este libro.', endpoint: '/api/v1/catalog/admin/books/{id}/copies',
        columns: [{ key: 'copy_code', label: 'Código', href: '/admin/copies/{id}' }, { key: 'status', label: 'Estado', type: 'status' }, { key: 'acquisition_date', label: 'Adquisición', type: 'date' }, { key: 'condition_notes', label: 'Notas', type: 'truncate' }],
        empty: 'Este libro todavía no tiene ejemplares registrados.',
        headerAction: { label: 'Registrar ejemplar', kind: 'link', href: '/admin/copies/new?bookId={id}', permission: 'copies.manage' }
      }],
      actions: [
        { label: 'Editar', kind: 'link', href: '/admin/books/{id}/edit', permission: 'books.update', primary: true },
        { label: 'Eliminar', kind: 'request', method: 'DELETE', url: '/api/v1/catalog/admin/books/{id}', permission: 'books.delete', danger: true, confirm: 'El libro dejará de aparecer en el catálogo. Podrás conservar su historial de préstamos. ¿Deseas eliminarlo?', redirect: '/admin/books' }
      ]
    }
  },

  authors: {
    key: 'authors', title: 'Autores', singular: 'autor', nav: 'authors', description: 'Consulta y administra los autores del catálogo.',
    endpoint: '/api/v1/catalog/admin/authors', permissions: { view: 'authors.manage', create: 'authors.manage', update: 'authors.manage' },
    searchPlaceholder: 'Buscar autor por nombre…', createLabel: 'Nuevo autor',
    emptyTitle: 'Aún no hay autores', emptyText: 'Registra autores para asociarlos a los libros.',
    columns: [{ key: 'name', label: 'Autor', join: ['first_name', 'last_name'], href: '/admin/authors/{id}' }, { key: 'book_count', label: 'Libros', type: 'number' }, { key: 'biography', label: 'Biografía', type: 'truncate' }, { key: 'created_at', label: 'Registrado', type: 'date' }],
    filters: [],
    rowActions: [{ label: 'Ver', kind: 'link', href: '/admin/authors/{id}' }, { label: 'Editar', kind: 'link', href: '/admin/authors/{id}/edit' }],
    form: {
      fields: [
        { name: 'firstName', label: 'Nombre(s)', type: 'text', required: true, maxLength: 120 },
        { name: 'lastName', label: 'Apellidos', type: 'text', required: true, maxLength: 120 },
        { name: 'biography', label: 'Biografía', type: 'textarea', maxLength: 10000, col: 12 }
      ]
    },
    detail: {
      title: '{first_name} {last_name}', subtitle: 'Autor',
      fields: [{ label: 'Biografía', key: 'biography', type: 'longtext' }, { label: 'Registrado', key: 'created_at', type: 'datetime' }, { label: 'Última actualización', key: 'updated_at', type: 'datetime' }],
      related: [{ title: 'Libros del autor', endpoint: '/api/v1/catalog/admin/authors/{id}/books', columns: [{ key: 'title', label: 'Título', href: '/admin/books/{id}' }, { key: 'isbn', label: 'ISBN' }, { key: 'status', label: 'Estado', type: 'status' }], empty: 'Este autor aún no está asociado a ningún libro.' }],
      actions: [{ label: 'Editar', kind: 'link', href: '/admin/authors/{id}/edit', primary: true }]
    }
  },

  categories: {
    key: 'categories', title: 'Categorías', singular: 'categoría', nav: 'categories', description: 'Organiza el catálogo por categorías temáticas.',
    endpoint: '/api/v1/catalog/admin/categories', permissions: { view: 'categories.manage', create: 'categories.manage', update: 'categories.manage' },
    searchPlaceholder: 'Buscar categoría…', createLabel: 'Nueva categoría',
    emptyTitle: 'Aún no hay categorías', emptyText: 'Crea categorías para clasificar los libros.',
    columns: [{ key: 'name', label: 'Categoría', href: '/admin/categories/{id}' }, { key: 'slug', label: 'Identificador' }, { key: 'description', label: 'Descripción', type: 'truncate' }, { key: 'book_count', label: 'Libros', type: 'number' }, { key: 'is_active', label: 'Estado', type: 'boolean' }],
    filters: [{ name: 'status', label: 'Estado', type: 'select', options: [{ value: 'active', label: 'Activas' }, { value: 'inactive', label: 'Inactivas' }] }],
    rowActions: [
      { label: 'Ver', kind: 'link', href: '/admin/categories/{id}' }, { label: 'Editar', kind: 'link', href: '/admin/categories/{id}/edit' },
      { label: 'Desactivar', kind: 'request', method: 'PATCH', url: '/api/v1/catalog/admin/categories/{id}/status', body: { isActive: false }, when: { field: 'is_active', in: [1, true] }, confirm: 'La categoría dejará de poder asignarse a nuevos libros. ¿Deseas desactivarla?' },
      { label: 'Activar', kind: 'request', method: 'PATCH', url: '/api/v1/catalog/admin/categories/{id}/status', body: { isActive: true }, when: { field: 'is_active', in: [0, false] } }
    ],
    form: {
      fields: [
        { name: 'name', label: 'Nombre', type: 'text', required: true, maxLength: 120 },
        { name: 'slug', label: 'Identificador (slug)', type: 'text', maxLength: 140, placeholder: 'se genera a partir del nombre', help: 'Minúsculas, números y guiones. Déjalo vacío para generarlo automáticamente.' },
        { name: 'description', label: 'Descripción', type: 'textarea', maxLength: 5000, col: 12 }
      ]
    },
    detail: {
      title: '{name}', subtitle: 'Categoría · {slug}', statusKey: 'is_active',
      fields: [{ label: 'Identificador', key: 'slug' }, { label: 'Estado', key: 'is_active', type: 'boolean' }, { label: 'Descripción', key: 'description', type: 'longtext' }, { label: 'Registrada', key: 'created_at', type: 'datetime' }],
      related: [{ title: 'Libros de la categoría', endpoint: '/api/v1/catalog/admin/categories/{id}/books', columns: [{ key: 'title', label: 'Título', href: '/admin/books/{id}' }, { key: 'isbn', label: 'ISBN' }, { key: 'status', label: 'Estado', type: 'status' }], empty: 'Esta categoría todavía no tiene libros.' }],
      actions: [
        { label: 'Editar', kind: 'link', href: '/admin/categories/{id}/edit', primary: true },
        { label: 'Desactivar', kind: 'request', method: 'PATCH', url: '/api/v1/catalog/admin/categories/{id}/status', body: { isActive: false }, when: { field: 'is_active', in: [1, true] }, confirm: 'La categoría dejará de poder asignarse a nuevos libros. ¿Deseas desactivarla?' },
        { label: 'Activar', kind: 'request', method: 'PATCH', url: '/api/v1/catalog/admin/categories/{id}/status', body: { isActive: true }, when: { field: 'is_active', in: [0, false] } }
      ]
    }
  },

  clients: {
    key: 'clients', title: 'Clientes', singular: 'cliente', nav: 'clients', description: 'Consulta y administra los registros de lectores.',
    endpoint: '/api/v1/clients', permissions: { view: 'clients.view', create: 'clients.create', update: 'clients.update' },
    searchPlaceholder: 'Buscar por nombre, correo o teléfono…', createLabel: 'Nuevo cliente',
    emptyTitle: 'Aún no hay clientes', emptyText: 'Registra a tu primer lector para poder realizar préstamos.',
    columns: [{ key: 'name', label: 'Cliente', join: ['first_name', 'last_name'], href: '/admin/clients/{id}' }, { key: 'email', label: 'Correo' }, { key: 'phone', label: 'Teléfono' }, { key: 'active_loans', label: 'Préstamos activos', type: 'number' }, { key: 'overdue_loans', label: 'Vencidos', type: 'number' }, { key: 'status', label: 'Estado', type: 'status' }],
    filters: [{ name: 'status', label: 'Estado', type: 'select', options: STATUS_CLIENT }],
    rowActions: [{ label: 'Ver', kind: 'link', href: '/admin/clients/{id}' }, { label: 'Editar', kind: 'link', href: '/admin/clients/{id}/edit', permission: 'clients.update' }],
    form: {
      fields: [
        { name: 'firstName', label: 'Nombre(s)', type: 'text', required: true, maxLength: 100 },
        { name: 'lastName', label: 'Apellidos', type: 'text', required: true, maxLength: 100 },
        { name: 'email', label: 'Correo electrónico', type: 'email', maxLength: 190, help: 'Debe ser único entre los clientes.' },
        { name: 'phone', label: 'Teléfono', type: 'tel', maxLength: 30 },
        { name: 'address', label: 'Dirección', type: 'text', maxLength: 500, col: 12 },
        { name: 'notes', label: 'Notas', type: 'textarea', maxLength: 10000, col: 12 }
      ]
    },
    detail: {
      title: '{first_name} {last_name}', subtitle: 'Cliente', statusKey: 'status',
      fields: [{ label: 'Correo', key: 'email' }, { label: 'Teléfono', key: 'phone' }, { label: 'Dirección', key: 'address' }, { label: 'Préstamos activos', key: 'active_loans', type: 'number' }, { label: 'Ejemplares vencidos', key: 'overdue_loans', type: 'number' }, { label: 'Préstamos totales', key: 'total_loans', type: 'number' }, { label: 'Registrado', key: 'created_at', type: 'datetime' }, { label: 'Notas', key: 'notes', type: 'longtext' }],
      related: [
        { title: 'Préstamos activos y vencidos', description: 'Ejemplares que el cliente tiene actualmente.', endpoint: '/api/v1/clients/{id}/loans?scope=active', columns: [{ key: 'loan_number', label: 'Folio', href: '/admin/loans/{loan_id}' }, { key: 'title', label: 'Libro' }, { key: 'copy_code', label: 'Ejemplar' }, { key: 'due_at', label: 'Vence', type: 'datetime' }, { key: 'status', label: 'Estado', type: 'status' }], empty: 'El cliente no tiene ejemplares prestados.' },
        { title: 'Historial de préstamos', endpoint: '/api/v1/clients/{id}/loans?scope=all', columns: [{ key: 'loan_number', label: 'Folio', href: '/admin/loans/{loan_id}' }, { key: 'loan_date', label: 'Fecha', type: 'date' }, { key: 'title', label: 'Libro' }, { key: 'due_at', label: 'Vencía', type: 'date' }, { key: 'returned_at', label: 'Devuelto', type: 'datetime' }, { key: 'status', label: 'Estado', type: 'status' }], empty: 'El cliente aún no tiene préstamos.' }
      ],
      actions: [
        { label: 'Nuevo préstamo', kind: 'link', href: '/admin/loans/new?clientId={id}', permission: 'loans.create', primary: true, when: { field: 'status', in: ['active'] } },
        { label: 'Editar', kind: 'link', href: '/admin/clients/{id}/edit', permission: 'clients.update' },
        { label: 'Desactivar', kind: 'request', method: 'PATCH', url: '/api/v1/clients/{id}/status', body: { status: 'inactive' }, permission: 'clients.disable', when: { field: 'status', in: ['active', 'blocked'] }, confirm: 'El cliente no podrá recibir nuevos préstamos. ¿Deseas desactivarlo?' },
        { label: 'Bloquear', kind: 'request', method: 'PATCH', url: '/api/v1/clients/{id}/status', body: { status: 'blocked' }, permission: 'clients.disable', danger: true, when: { field: 'status', in: ['active', 'inactive'] }, confirm: 'El cliente quedará bloqueado y no podrá recibir préstamos. ¿Continuar?' },
        { label: 'Activar', kind: 'request', method: 'PATCH', url: '/api/v1/clients/{id}/status', body: { status: 'active' }, permission: 'clients.disable', when: { field: 'status', in: ['inactive', 'blocked'] } }
      ]
    }
  },

  copies: {
    key: 'copies', title: 'Ejemplares', singular: 'ejemplar', nav: 'copies', description: 'Controla existencias, disponibilidad y estado físico.',
    endpoint: '/api/v1/copies', permissions: { view: 'copies.view', create: 'copies.manage', update: 'copies.manage' },
    searchPlaceholder: 'Buscar por código, título o ISBN…', createLabel: 'Nuevo ejemplar',
    emptyTitle: 'Aún no hay ejemplares', emptyText: 'Registra ejemplares físicos para poder prestar los libros.',
    columns: [{ key: 'copy_code', label: 'Código', href: '/admin/copies/{id}' }, { key: 'title', label: 'Libro', href: '/admin/books/{book_id}', type: 'truncate' }, { key: 'isbn', label: 'ISBN' }, { key: 'status', label: 'Estado', type: 'status' }, { key: 'acquisition_date', label: 'Adquisición', type: 'date' }],
    filters: [
      { name: 'status', label: 'Estado', type: 'select', options: STATUS_COPY },
      { name: 'bookId', label: 'Libro', type: 'lookup', lookup: { endpoint: '/api/v1/lookups/books', label: '{title}' } }
    ],
    rowActions: [
      { label: 'Ver', kind: 'link', href: '/admin/copies/{id}' }, { label: 'Editar', kind: 'link', href: '/admin/copies/{id}/edit', permission: 'copies.manage' },
      {
        label: 'Cambiar estado', kind: 'form', permission: 'copies.manage', method: 'PATCH', url: '/api/v1/copies/{id}/status', title: 'Cambiar estado del ejemplar', submitLabel: 'Guardar estado', when: { field: 'status', in: ['available', 'damaged', 'lost', 'maintenance'] },
        fields: [{ name: 'status', label: 'Nuevo estado', type: 'select', required: true, valueKey: 'status', options: STATUS_COPY.filter((o) => o.value !== 'on_loan') }]
      }
    ],
    form: {
      fields: [
        { name: 'bookId', label: 'Libro', type: 'lookup', required: true, numeric: true, only: 'create', lookup: { endpoint: '/api/v1/lookups/books', label: '{title}' }, prefillQuery: 'bookId', col: 12 },
        { name: 'copyCode', label: 'Código del ejemplar', type: 'text', required: true, maxLength: 80, help: 'Identificador único del ejemplar (p. ej. el de la etiqueta).' },
        { name: 'acquisitionDate', label: 'Fecha de adquisición', type: 'date' },
        { name: 'acquisitionPrice', label: 'Precio de adquisición', type: 'number', min: 0, step: 0.01 },
        { name: 'conditionNotes', label: 'Notas sobre el estado', type: 'textarea', maxLength: 5000, col: 12 }
      ]
    },
    detail: {
      title: '{copy_code}', subtitle: '{title}', statusKey: 'status',
      fields: [{ label: 'Libro', key: 'title', type: 'link', href: '/admin/books/{book_id}' }, { label: 'ISBN', key: 'isbn' }, { label: 'Cliente actual', key: 'current_client' }, { label: 'Vence', key: 'current_due_at', type: 'datetime' }, { label: 'Fecha de adquisición', key: 'acquisition_date', type: 'date' }, { label: 'Precio de adquisición', key: 'acquisition_price', type: 'money' }, { label: 'Registrado', key: 'created_at', type: 'datetime' }, { label: 'Notas', key: 'condition_notes', type: 'longtext' }],
      related: [{ title: 'Historial de movimientos', description: 'Altas, préstamos, devoluciones y cambios de estado.', endpoint: '/api/v1/copies/{id}/movements', columns: [{ key: 'moved_at', label: 'Fecha', type: 'datetime' }, { key: 'movement_type', label: 'Movimiento', type: 'status' }, { key: 'previous_status', label: 'De', type: 'status' }, { key: 'new_status', label: 'A', type: 'status' }, { key: 'administrator', label: 'Responsable' }, { key: 'notes', label: 'Notas', type: 'truncate' }], empty: 'Sin movimientos registrados.' }],
      actions: [
        { label: 'Editar', kind: 'link', href: '/admin/copies/{id}/edit', permission: 'copies.manage', primary: true },
        {
          label: 'Cambiar estado', kind: 'form', permission: 'copies.manage', method: 'PATCH', url: '/api/v1/copies/{id}/status', title: 'Cambiar estado del ejemplar', submitLabel: 'Guardar estado', when: { field: 'status', in: ['available', 'damaged', 'lost', 'maintenance'] },
          fields: [{ name: 'status', label: 'Nuevo estado', type: 'select', required: true, valueKey: 'status', options: STATUS_COPY.filter((o) => o.value !== 'on_loan') }]
        }
      ]
    }
  },

  loans: {
    key: 'loans', title: 'Préstamos', singular: 'préstamo', nav: 'loans', description: 'Consulta los préstamos activos, vencidos y concluidos.',
    endpoint: '/api/v1/loans', permissions: { view: 'loans.view', create: 'loans.create' },
    searchPlaceholder: 'Buscar por folio, cliente, libro o ejemplar…', createLabel: 'Nuevo préstamo', createHref: '/admin/loans/new',
    emptyTitle: 'No hay préstamos', emptyText: 'Los préstamos que registres aparecerán aquí.',
    columns: [
      { key: 'loan_number', label: 'Folio', href: '/admin/loans/{id}' }, { key: 'client', label: 'Cliente', join: ['first_name', 'last_name'], href: '/admin/clients/{client_id}' },
      { key: 'loan_date', label: 'Fecha', type: 'date' }, { key: 'active_copies', label: 'Pendientes', type: 'ratio', total: 'total_copies' },
      { key: 'next_due_at', label: 'Próximo vencimiento', type: 'date' }, { key: 'overdue_copies', label: 'Vencidos', type: 'number' },
      { key: 'status', label: 'Estado', type: 'status', overdueKey: 'overdue_copies' }
    ],
    filters: [
      { name: 'status', label: 'Estado', type: 'select', options: [{ value: 'active', label: 'Activos' }, { value: 'overdue', label: 'Con ejemplares vencidos' }, { value: 'partially_returned', label: 'Devueltos parcialmente' }, { value: 'returned', label: 'Devueltos' }, { value: 'cancelled', label: 'Cancelados' }] },
      { name: 'clientId', label: 'Cliente', type: 'lookup', lookup: { endpoint: '/api/v1/lookups/clients', label: '{name}' } },
      { name: 'from', label: 'Desde', type: 'date' }, { name: 'to', label: 'Hasta', type: 'date' }
    ],
    rowActions: [{ label: 'Ver', kind: 'link', href: '/admin/loans/{id}' }],
    detail: {
      title: 'Préstamo {loan_number}', subtitle: '{first_name} {last_name}', statusKey: 'status',
      fields: [{ label: 'Cliente', key: 'first_name', join: ['first_name', 'last_name'], type: 'link', href: '/admin/clients/{client_id}' }, { label: 'Correo', key: 'email' }, { label: 'Teléfono', key: 'phone' }, { label: 'Fecha del préstamo', key: 'loan_date', type: 'datetime' }, { label: 'Notas', key: 'notes', type: 'longtext' }],
      related: [{
        title: 'Ejemplares del préstamo', inline: 'items', empty: 'El préstamo no tiene ejemplares.',
        columns: [{ key: 'title', label: 'Libro' }, { key: 'copy_code', label: 'Ejemplar', href: '/admin/copies/{copy_id}' }, { key: 'due_at', label: 'Vence', type: 'datetime' }, { key: 'status', label: 'Estado', type: 'status', overdueKey: 'is_overdue' }, { key: 'returned_at', label: 'Devuelto', type: 'datetime' }, { key: 'copy_condition', label: 'Condición', type: 'status' }, { key: 'fine_amount', label: 'Multa', type: 'money', href: '/admin/fines/{fine_id}' }],
        rowActions: [{ ...returnForm, extraBody: { loanDetailId: '{id}' }, url: '/api/v1/loans/{loan_id}/returns' }]
      }],
      actions: [{ label: 'Cancelar préstamo', kind: 'request', method: 'POST', url: '/api/v1/loans/{id}/cancel', permission: 'loans.cancel', danger: true, when: { field: 'status', in: ['active', 'partially_returned'] }, confirm: 'Se cancelarán los ejemplares pendientes y volverán a quedar disponibles. ¿Deseas cancelar el préstamo?' }]
    }
  },

  returns: {
    key: 'returns', title: 'Devoluciones', singular: 'devolución', nav: 'returns', description: 'Historial de devoluciones registradas.',
    endpoint: '/api/v1/returns', permissions: { view: 'returns.view', create: 'returns.create' },
    searchPlaceholder: 'Buscar por folio, cliente, libro o ejemplar…', createLabel: 'Registrar devolución', createHref: '/admin/returns/new',
    emptyTitle: 'No hay devoluciones', emptyText: 'Las devoluciones que registres aparecerán aquí.',
    columns: [
      { key: 'loan_number', label: 'Folio', href: '/admin/loans/{loan_id}' }, { key: 'title', label: 'Libro', type: 'truncate' }, { key: 'copy_code', label: 'Ejemplar' },
      { key: 'client', label: 'Cliente', join: ['first_name', 'last_name'] }, { key: 'returned_at', label: 'Devuelto', type: 'datetime' }, { key: 'days_late', label: 'Días de retraso', type: 'number' },
      { key: 'copy_condition', label: 'Condición', type: 'status' }, { key: 'fine_amount', label: 'Multa', type: 'money', href: '/admin/fines/{fine_id}' }, { key: 'received_by_name', label: 'Recibió' }
    ],
    filters: [
      { name: 'condition', label: 'Condición', type: 'select', options: [{ value: 'good', label: 'Buen estado' }, { value: 'damaged', label: 'Dañado' }, { value: 'lost', label: 'Perdido' }] },
      { name: 'from', label: 'Desde', type: 'date' }, { name: 'to', label: 'Hasta', type: 'date' }
    ]
  },

  'pending-returns': {
    key: 'pending-returns', title: 'Registrar devolución', singular: 'ejemplar pendiente', nav: 'returns', description: 'Busca el ejemplar que se devuelve y regístralo. Se muestran los retrasos y la multa estimada.',
    endpoint: '/api/v1/loans/pending-returns', permissions: { view: 'returns.create', create: 'returns.create' },
    searchPlaceholder: 'Buscar por folio, cliente, libro o código del ejemplar…',
    emptyTitle: 'No hay ejemplares pendientes', emptyText: 'No se encontraron ejemplares prestados con ese criterio.',
    columns: [
      { key: 'loan_number', label: 'Folio', href: '/admin/loans/{loan_id}' }, { key: 'client', label: 'Cliente', join: ['first_name', 'last_name'], href: '/admin/clients/{client_id}' },
      { key: 'title', label: 'Libro', type: 'truncate' }, { key: 'copy_code', label: 'Ejemplar' }, { key: 'due_at', label: 'Vence', type: 'datetime' },
      { key: 'days_late', label: 'Días de retraso', type: 'number' }, { key: 'estimated_fine', label: 'Multa estimada', type: 'money' }
    ],
    filters: [{ name: 'overdue', label: 'Vencimiento', type: 'select', options: [{ value: '1', label: 'Solo vencidos' }] }],
    rowActions: [{ ...returnForm, when: undefined, extraBody: { loanDetailId: '{loan_detail_id}' } }]
  },

  fines: {
    key: 'fines', title: 'Multas', singular: 'multa', nav: 'fines', description: 'Consulta saldos, pagos y condonaciones.',
    endpoint: '/api/v1/fines', permissions: { view: 'fines.view' },
    searchPlaceholder: 'Buscar por folio, cliente o libro…',
    emptyTitle: 'No hay multas', emptyText: 'Las multas por retraso generadas al devolver ejemplares aparecerán aquí.',
    columns: [{ key: 'loan_number', label: 'Préstamo', href: '/admin/fines/{id}' }, { key: 'client', label: 'Cliente', join: ['first_name', 'last_name'] }, { key: 'title', label: 'Libro', type: 'truncate' }, { key: 'days_overdue', label: 'Días', type: 'number' }, { key: 'amount', label: 'Importe', type: 'money' }, { key: 'balance', label: 'Saldo', type: 'money' }, { key: 'status', label: 'Estado', type: 'status' }],
    filters: [{ name: 'status', label: 'Estado', type: 'select', options: [{ value: 'pending', label: 'Pendientes' }, { value: 'partially_paid', label: 'Pago parcial' }, { value: 'paid', label: 'Pagadas' }, { value: 'waived', label: 'Condonadas' }] }],
    rowActions: [{ label: 'Ver', kind: 'link', href: '/admin/fines/{id}' }],
    detail: {
      title: 'Multa del préstamo {loan_number}', subtitle: '{first_name} {last_name} · {title}', statusKey: 'status',
      fields: [{ label: 'Cliente', key: 'first_name', join: ['first_name', 'last_name'], type: 'link', href: '/admin/clients/{client_id}' }, { label: 'Libro', key: 'title' }, { label: 'Ejemplar', key: 'copy_code' }, { label: 'Préstamo', key: 'loan_number', type: 'link', href: '/admin/loans/{loan_id}' }, { label: 'Debía devolverse', key: 'due_at', type: 'datetime' }, { label: 'Devuelto', key: 'returned_at', type: 'datetime' }, { label: 'Días de retraso', key: 'days_overdue', type: 'number' }, { label: 'Tarifa diaria aplicada', key: 'daily_rate_snapshot', type: 'money' }, { label: 'Importe', key: 'amount', type: 'money' }, { label: 'Pagado', key: 'paid_amount', type: 'money' }, { label: 'Saldo', key: 'balance', type: 'money' }, { label: 'Condonada por', key: 'waived_by_name' }, { label: 'Motivo de condonación', key: 'waiver_reason', type: 'longtext' }],
      related: [{ title: 'Pagos registrados', inline: 'payments', empty: 'Aún no se han registrado pagos.', columns: [{ key: 'paid_at', label: 'Fecha', type: 'datetime' }, { key: 'amount', label: 'Importe', type: 'money' }, { key: 'payment_method', label: 'Método', type: 'status' }, { key: 'reference', label: 'Referencia' }, { key: 'received_by_name', label: 'Recibió' }] }],
      actions: [
        {
          label: 'Registrar pago', kind: 'form', permission: 'fines.pay', primary: true, method: 'POST', url: '/api/v1/fines/{id}/payments', title: 'Registrar pago', submitLabel: 'Registrar pago', when: { field: 'status', in: ['pending', 'partially_paid'] },
          fields: [
            { name: 'amount', label: 'Importe', type: 'number', required: true, min: 0.01, step: 0.01, default: '{balance}', help: 'No puede superar el saldo pendiente.' },
            { name: 'paymentMethod', label: 'Método de pago', type: 'select', required: true, default: 'cash', options: [{ value: 'cash', label: 'Efectivo' }, { value: 'card', label: 'Tarjeta' }, { value: 'bank_transfer', label: 'Transferencia' }, { value: 'other', label: 'Otro' }] },
            { name: 'reference', label: 'Referencia', type: 'text', maxLength: 120 },
            { name: 'notes', label: 'Notas', type: 'text', maxLength: 500 }
          ]
        },
        {
          label: 'Condonar', kind: 'form', permission: 'fines.waive', danger: true, method: 'POST', url: '/api/v1/fines/{id}/waive', title: 'Condonar multa', submitLabel: 'Condonar multa', when: { field: 'status', in: ['pending', 'partially_paid'] },
          fields: [{ name: 'reason', label: 'Motivo de la condonación', type: 'textarea', required: true, maxLength: 500, help: 'Mínimo 5 caracteres. Queda registrado en la auditoría.' }]
        }
      ]
    }
  },

  administrators: {
    key: 'administrators', title: 'Administradores', singular: 'administrador', nav: 'administrators', description: 'Gestiona las cuentas del personal administrativo.',
    endpoint: '/api/v1/admin/administrators', permissions: { view: 'administrators.view', create: 'administrators.create', update: 'administrators.update' },
    searchPlaceholder: 'Buscar por nombre o correo…', createLabel: 'Nuevo administrador',
    emptyTitle: 'No hay administradores', emptyText: 'Registra cuentas para el personal de la biblioteca.',
    columns: [{ key: 'name', label: 'Administrador', join: ['first_name', 'last_name'], href: '/admin/administrators/{id}' }, { key: 'email', label: 'Correo' }, { key: 'roles', label: 'Roles', type: 'truncate' }, { key: 'last_login_at', label: 'Último acceso', type: 'datetime' }, { key: 'status', label: 'Estado', type: 'status' }],
    filters: [
      { name: 'status', label: 'Estado', type: 'select', options: [{ value: 'active', label: 'Activa' }, { value: 'inactive', label: 'Inactiva' }, { value: 'locked', label: 'Bloqueada' }] },
      { name: 'roleId', label: 'Rol', type: 'select', source: { endpoint: '/api/v1/lookups/roles', path: 'items', value: 'id', label: 'name' } }
    ],
    rowActions: [{ label: 'Ver', kind: 'link', href: '/admin/administrators/{id}' }, { label: 'Editar', kind: 'link', href: '/admin/administrators/{id}/edit', permission: 'administrators.update' }],
    form: {
      fields: [
        { name: 'firstName', label: 'Nombre(s)', type: 'text', required: true, maxLength: 100 },
        { name: 'lastName', label: 'Apellidos', type: 'text', required: true, maxLength: 100 },
        { name: 'email', label: 'Correo electrónico', type: 'email', required: true, maxLength: 190 },
        { name: 'phone', label: 'Teléfono', type: 'tel', maxLength: 30 },
        { name: 'password', label: 'Contraseña inicial', type: 'password', required: true, only: 'create', min: 12, maxLength: 200, help: 'Mínimo 12 caracteres. La persona podrá cambiarla desde su perfil.' },
        { name: 'roleIds', label: 'Roles', type: 'lookup-multi', required: true, only: 'create', lookup: { endpoint: '/api/v1/lookups/roles', label: '{name}' }, col: 12, help: 'Solo puedes asignar roles cuyos permisos tú también tienes.' }
      ]
    },
    detail: {
      title: '{first_name} {last_name}', subtitle: '{email}', statusKey: 'status',
      fields: [{ label: 'Teléfono', key: 'phone' }, { label: 'Roles', key: 'roles' }, { label: 'Último acceso', key: 'last_login_at', type: 'datetime' }, { label: 'Registrado', key: 'created_at', type: 'datetime' }],
      related: [{ title: 'Permisos efectivos', description: 'Permisos otorgados por sus roles activos.', inline: 'permissions', empty: 'Sin permisos asignados.', columns: [{ key: 'module', label: 'Módulo' }, { key: 'name', label: 'Permiso' }, { key: 'code', label: 'Código' }] }],
      actions: [
        { label: 'Editar', kind: 'link', href: '/admin/administrators/{id}/edit', permission: 'administrators.update', primary: true },
        {
          label: 'Cambiar roles', kind: 'form', permission: 'administrators.update', method: 'PUT', url: '/api/v1/admin/administrators/{id}/roles', title: 'Cambiar roles', submitLabel: 'Guardar roles',
          fields: [{ name: 'roleIds', label: 'Roles', type: 'lookup-multi', required: true, valueKey: 'roles_detail', lookup: { endpoint: '/api/v1/lookups/roles', label: '{name}' } }]
        },
        { label: 'Desactivar', kind: 'request', method: 'PATCH', url: '/api/v1/admin/administrators/{id}/status', body: { status: 'inactive' }, permission: 'administrators.disable', when: { field: 'status', in: ['active', 'locked'] }, confirm: 'La persona no podrá iniciar sesión. ¿Deseas desactivar la cuenta?' },
        { label: 'Bloquear', kind: 'request', method: 'PATCH', url: '/api/v1/admin/administrators/{id}/status', body: { status: 'locked' }, permission: 'administrators.disable', danger: true, when: { field: 'status', in: ['active', 'inactive'] }, confirm: 'La cuenta quedará bloqueada. ¿Continuar?' },
        { label: 'Activar', kind: 'request', method: 'PATCH', url: '/api/v1/admin/administrators/{id}/status', body: { status: 'active' }, permission: 'administrators.disable', when: { field: 'status', in: ['inactive', 'locked'] } }
      ]
    }
  },

  audit: {
    key: 'audit', title: 'Auditoría', singular: 'evento', nav: 'audit', description: 'Consulta las acciones realizadas por los administradores y la IA.',
    endpoint: '/api/v1/system/audit', permissions: { view: 'audit.view' }, pageSize: 20,
    searchPlaceholder: 'Buscar por acción, entidad o identificador…',
    emptyTitle: 'No hay eventos', emptyText: 'No se encontraron eventos con los filtros seleccionados.',
    columns: [{ key: 'created_at', label: 'Fecha', type: 'datetime', href: '/admin/audit/{id}' }, { key: 'administrator', label: 'Administrador' }, { key: 'action', label: 'Acción' }, { key: 'entity_type', label: 'Entidad' }, { key: 'entity_id', label: 'ID' }, { key: 'source', label: 'Origen', type: 'status' }],
    filters: [
      { name: 'administratorId', label: 'Administrador', type: 'select', source: { endpoint: '/api/v1/system/audit/filters', path: 'administrators', value: 'id', label: 'name' } },
      { name: 'action', label: 'Acción', type: 'select', source: { endpoint: '/api/v1/system/audit/filters', path: 'actions' } },
      { name: 'entityType', label: 'Entidad', type: 'select', source: { endpoint: '/api/v1/system/audit/filters', path: 'entityTypes' } },
      { name: 'source', label: 'Origen', type: 'select', options: [{ value: 'web', label: 'Web' }, { value: 'api', label: 'API' }, { value: 'ai', label: 'Asistente IA' }, { value: 'system', label: 'Sistema' }] },
      { name: 'from', label: 'Desde', type: 'date' }, { name: 'to', label: 'Hasta', type: 'date' }
    ],
    rowActions: [{ label: 'Detalle', kind: 'link', href: '/admin/audit/{id}' }],
    detail: {
      title: 'Evento #{id}', subtitle: '{action}',
      fields: [{ label: 'Fecha', key: 'created_at', type: 'datetime' }, { label: 'Administrador', key: 'administrator' }, { label: 'Correo', key: 'email' }, { label: 'Acción', key: 'action' }, { label: 'Entidad', key: 'entity_type' }, { label: 'Identificador de la entidad', key: 'entity_id' }, { label: 'Origen', key: 'source', type: 'status' }, { label: 'Dirección IP', key: 'ip_address' }, { label: 'Navegador', key: 'user_agent', type: 'longtext' }, { label: 'Datos anteriores', key: 'before_data', type: 'json' }, { label: 'Datos posteriores', key: 'after_data', type: 'json' }]
    }
  }
};

/** Elementos de la barra lateral, agrupados. `permission` decide si se muestran. */
export const navigation: Array<{ label: string; items: Array<{ key: string; label: string; href: string; permission: string; icon: string }> }> = [
  {
    label: 'PRINCIPAL', items: [
      { key: 'dashboard', label: 'Resumen', href: '/admin', permission: 'dashboard.view', icon: '▦' },
      { key: 'ai-assistant', label: 'Asistente IA', href: '/admin/ai-assistant', permission: 'ai.use', icon: '✦' }
    ]
  },
  {
    label: 'CATÁLOGO', items: [
      { key: 'books', label: 'Libros', href: '/admin/books', permission: 'books.view', icon: '▤' },
      { key: 'authors', label: 'Autores', href: '/admin/authors', permission: 'authors.manage', icon: '✎' },
      { key: 'categories', label: 'Categorías', href: '/admin/categories', permission: 'categories.manage', icon: '◈' },
      { key: 'copies', label: 'Ejemplares', href: '/admin/copies', permission: 'copies.view', icon: '▣' }
    ]
  },
  {
    label: 'CIRCULACIÓN', items: [
      { key: 'clients', label: 'Clientes', href: '/admin/clients', permission: 'clients.view', icon: '♙' },
      { key: 'loans', label: 'Préstamos', href: '/admin/loans', permission: 'loans.view', icon: '⇄' },
      { key: 'returns', label: 'Devoluciones', href: '/admin/returns', permission: 'returns.view', icon: '↩' },
      { key: 'fines', label: 'Multas', href: '/admin/fines', permission: 'fines.view', icon: '$' }
    ]
  },
  {
    label: 'ANÁLISIS', items: [
      { key: 'statistics', label: 'Estadísticas', href: '/admin/statistics', permission: 'statistics.view', icon: '◔' },
      { key: 'audit', label: 'Auditoría', href: '/admin/audit', permission: 'audit.view', icon: '◷' }
    ]
  },
  {
    label: 'SISTEMA', items: [
      { key: 'administrators', label: 'Administradores', href: '/admin/administrators', permission: 'administrators.view', icon: '♧' },
      { key: 'roles', label: 'Roles y permisos', href: '/admin/roles', permission: 'roles.manage', icon: '⚙' },
      { key: 'settings', label: 'Configuración', href: '/admin/settings', permission: 'settings.manage', icon: '☷' }
    ]
  }
];
