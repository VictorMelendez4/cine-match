# Feedback externo Kinori, 2026-12-28

Sitio probado: https://kinori.vercel.app/
Contexto: QA como reclutador desde LinkedIn, solo lectura, modo local, nombres genéricos Persona 1/2/3.

## Veredicto
No destacar todavía en LinkedIn. La interfaz y propuesta se entienden, pero el flujo principal falló en producción.

## Funcionó
- Carga inicial y catálogo real con portadas y plataformas de México.
- Sala local Amigos, un solo celular, 3 personas por defecto dentro del rango 2 a 5, sin registro.
- Búsqueda TMDB y guardado de favoritas: Coco (2017), Breaking Bad, Interestelar.
- Nombre Kinori consistente y UI mobile-first.

## Falló
1. Pulsar Empezar con 3 personas y favoritas devolvió error interno. Reintento igual. Nunca se llegó a mazo ni recomendaciones.
2. Modo Pareja local con 2 personas también falló al Empezar, incluso tras esperar unos 20 segundos.
3. Elige por mí devolvió error interno y no pudo elegir recomendación.
4. Tras recargar, portada vacía con mensajes de no cargar portada y sin títulos por filtros; reintentar no resolvió. Banners de error apilados.
5. Guardar favoritas cerraba la sala y regresaba a portada; había que reentrar y elegir un solo celular cada vez. Datos conservados, flujo confuso.

## Menores
- En Amigos aparece texto de afinar el mazo en pareja. Alterna Favoritas/Favoritos.
- Resultados ruidosos y futuros, por ejemplo Coco 2 (2029) con calificación.
- Búsqueda global reutiliza selector de favoritas y puede confundir.
- Falta frase hero explícita de valor.

## Criterio de aceptación
- Sesión local de 3 personas completa hasta ver match/recomendaciones en producción.
- Pareja y Elige por mí sin error interno.
- Portada carga tras recargar o muestra fallback honesto sin culpar filtros.
- Guardar favoritas regresa a la misma sala/modo.
- Sin banners apilados ni estados vacíos engañosos.
