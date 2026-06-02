# Pokédex

Una Pokédex web construida con HTML, CSS y JavaScript vanilla que consume la [PokéAPI](https://pokeapi.co/) pública.

## ¿Qué hace?

- Muestra los primeros 1025 Pokémon en tarjetas con imagen, número, nombre y tipos
- Búsqueda en tiempo real por nombre o número (ej: `pikachu`, `25`)
- Paginación incremental con botón "Cargar más"
- Modal de detalle con descripción, altura y peso
- Sistema de **favoritos** persistido en `localStorage`
- Vista filtrada que muestra solo los favoritos guardados
- Diseño responsive estilo Pokédex retro

## Cómo usarlo

No requiere instalación ni servidor. Solo abrí `index.html` en el navegador.

```
doble click en index.html
```

La app se conecta automáticamente a la PokéAPI para traer los datos. Necesitás conexión a internet.

## Estructura

```
app 1/
├── index.html   # estructura y layout de la app
├── styles.css   # estilos (diseño retro tipo Pokédex)
└── app.js       # toda la lógica: API, render, favoritos, búsqueda, modal
```

## Tecnologías

- HTML5 / CSS3 / JavaScript (ES2020+)
- [PokéAPI v2](https://pokeapi.co/api/v2) — API REST pública, sin autenticación
- `localStorage` para persistir favoritos entre sesiones
- Google Fonts (Nunito + Silkscreen)
