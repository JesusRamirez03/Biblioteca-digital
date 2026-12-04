const results = document.querySelector('#public-catalog-results');
const empty = document.querySelector('#public-catalog-empty');
const form = document.querySelector('#public-search-form');
const input = document.querySelector('#public-search');

function makeBookCard(book) {
  const article = document.createElement('article'); article.className = 'public-book-card';
  const cover = document.createElement('div'); cover.className = 'book-cover-placeholder'; cover.textContent = 'B';
  if (book.cover_url) { const image = document.createElement('img'); image.src = book.cover_url; image.alt = `Portada de ${book.title}`; image.loading = 'lazy'; image.onerror = () => image.replaceWith(cover); cover.replaceWith(image); }
  const body = document.createElement('div'); body.className = 'public-book-body';
  const category = document.createElement('span'); category.className = 'book-category'; category.textContent = book.category || 'Biblioteca';
  const title = document.createElement('h3'); title.textContent = book.title;
  const authors = document.createElement('p'); authors.textContent = book.authors || 'Autor no especificado';
  const availability = document.createElement('span'); availability.className = 'book-availability'; availability.textContent = Number(book.available_copies) > 0 ? 'Disponible' : 'Sin ejemplares disponibles';
  body.append(category, title, authors, availability); article.append(cover, body); return article;
}

async function loadCatalog(search = '') {
  results.replaceChildren(); const loading = document.createElement('div'); loading.className = 'catalog-loading'; loading.textContent = 'Buscando libros…'; results.append(loading); empty.classList.add('d-none');
  try {
    const response = await fetch(`/api/v1/catalog/books?limit=24&search=${encodeURIComponent(search)}`, { headers: { Accept: 'application/json' } });
    const payload = await response.json(); if (!response.ok || !payload.success) throw new Error(payload.message || 'No se pudo cargar el catálogo.');
    results.replaceChildren();
    if (!payload.data.items.length) { empty.classList.remove('d-none'); return; }
    payload.data.items.forEach((book) => results.append(makeBookCard(book)));
  } catch (error) { results.replaceChildren(); const message = document.createElement('p'); message.className = 'catalog-loading'; message.textContent = error instanceof Error ? error.message : 'No se pudo cargar el catálogo.'; results.append(message); }
}
form?.addEventListener('submit', (event) => { event.preventDefault(); loadCatalog(input.value.trim()); });
loadCatalog();
