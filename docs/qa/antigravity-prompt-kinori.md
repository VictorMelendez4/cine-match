Actúa como ingeniero senior de depuración en este repo de Kinori. Lee FEEDBACK-KINORI.md y usa las skills production-bug-hunt y recruiter-qa si están disponibles.

Primero reproduce y diagnostica, sin refactorizar de más: en producción https://kinori.vercel.app/ el flujo local Empezar falla con error interno en grupo de 3 y en pareja, Elige por mí también falla, y la portada puede quedar vacía tras recargar. Catálogo/búsqueda y guardado de favoritas sí respondieron.

Quiero que:
1. Identifiques la causa raíz con evidencia: rutas/endpoints frontend, variables de entorno, URL del backend en Vercel, CORS, timeouts, TMDB/JustWatch, logs y diferencias local vs producción.
2. Corrijas lo mínimo necesario y añadas fallback honesto si una API externa falla.
3. Corrijas que guardar favoritas regrese a la misma sala y modo.
4. Evites banners apilados y mensajes que culpen filtros cuando sea error de servidor.
5. Añadas o ajustes pruebas para: crear sala local, guardar favoritas, empezar sesión, obtener recomendaciones, Elige por mí y portada sin datos.
6. Ejecutes tests/lint/build relevantes y me entregues resumen con causa raíz, archivos cambiados, comandos corridos, riesgos y qué debo verificar tras desplegar.

No afirmes que está listo para LinkedIn hasta completar en producción una sesión de 3 personas hasta ver el match.
