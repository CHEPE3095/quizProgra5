## Mis Lugares Favoritos 

App móvil en Expo que permite guardar lugares favoritos tocando el mapa, persistirlos en SQLite y volver a mostrarlos al reabrir la app.

### Stack 

- Expo (React Native)
- expo-location (geolocalización)
- expo-sqlite (persistencia local)
- react-native-maps (mapa y marcadores)

### Qué hace la app (flujo)

1. Al iniciar:
   - Abre/crea la base SQLite (`places.db`).
   - Crea la tabla `places` si no existe.
   - Carga los lugares guardados y los muestra como marcadores.
2. Ubicación:
   - Solicita permiso de ubicación (foreground).
   - Si se concede, obtiene la ubicación actual y centra el mapa.
   - Si se deniega o falla, centra el mapa en una región por defecto (la app no crashea).
3. Crear lugar:
   - Tap largo en el mapa (`onLongPress`) abre un modal para escribir el nombre.
   - Guarda `(name, latitude, longitude)` en SQLite.
   - Actualiza el estado para que el marcador aparezca al instante.
4. Menú rápido:
   - Muestra hasta 3 lugares recientes como “chips” arriba del mapa.
   - Al tocar uno, el mapa se centra en ese lugar.
5. Borrar lugar:
   - Al tocar un marcador, se abre un modal de confirmación.
   - Al confirmar, se elimina en SQLite y desaparece del mapa.

### Estructura de datos (SQLite)

Tabla: `places`

| Campo | Tipo | Descripción |
|------|------|-------------|
| id | INTEGER (PK AUTOINCREMENT) | Identificador del lugar |
| name | TEXT | Nombre del lugar |
| latitude | REAL | Latitud |
| longitude | REAL | Longitud |

### Cómo correr el proyecto

1. Instalar dependencias:

```bash
npm install
```

2. Iniciar Expo:

```bash
npm run start
```

3. Ejecutar en Android (emulador o dispositivo):

```bash
npm run android
```

### Archivos principales

- `App.js`: contiene todo el flujo (SQLite + permisos + mapa + UI).
- `app.json`: permisos y configuración (incluye permisos de Android y mensaje de iOS para ubicación).

### Explicación paso a paso del código (App.js)

#### 1) Imports

Se importan:

- React hooks: `useState`, `useEffect`, `useMemo`, `useRef`
- UI: `SafeAreaView`, `View`, `Text`, `Modal`, `TextInput`, etc.
- `expo-location`: pedir permisos y obtener ubicación actual
- `expo-sqlite`: abrir DB y ejecutar queries
- `react-native-maps`: `MapView` y `Marker`

#### 2) State y refs

- `dbReady`: evita renderizar el mapa antes de inicializar SQLite.
- `dbRef`: referencia a la DB para usarla en funciones sin reabrirla.
- `mapRef`: referencia al mapa para animar centrado (`animateToRegion`).
- `places`: lista de lugares en memoria (lo que se dibuja como marcadores).
- `modalVisible`, `draftName`, `draftCoordinate`: modal de creación de lugar.
- `deleteModalVisible`, `placeToDelete`: modal de confirmación de borrado.
- `errorMessage`: mensajes de error mostrados como “toast” (se cierran al tocarlos).

#### 3) useMemo (valores derivados)

- `placesCountLabel`: texto “X lugares” para el header.
- `topThreePlaces`: hasta 3 lugares recientes (se usan en el menú rápido).

#### 4) useEffect: inicializar SQLite y cargar lugares

En el primer `useEffect`:

- `openDatabaseAsync('places.db')` abre/crea la DB.
- `CREATE TABLE IF NOT EXISTS ...` asegura la tabla.
- `SELECT ... ORDER BY id DESC` carga lugares existentes.
- `setPlaces(...)` actualiza estado y dibuja marcadores.

Se usa la bandera `cancelled` para evitar `setState` si el componente se desmonta antes de que termine una promesa.

#### 5) useEffect: permisos y ubicación actual

En el segundo `useEffect`:

- `requestForegroundPermissionsAsync()` pide permiso.
- Si es `granted`: `getCurrentPositionAsync()` trae coordenadas y se setea `region`.
- Si no es `granted` o hay error: se setea una región por defecto y se muestra un mensaje.

#### 6) Crear lugar (tap largo + modal + INSERT)

- `onLongPress` del mapa llama `openNewPlaceModal(coordinate)`.
- `savePlace()` valida nombre, hace:

```sql
INSERT INTO places (name, latitude, longitude) VALUES (?, ?, ?);
```

- Usa `lastInsertRowId` para armar el objeto del nuevo lugar.
- Actualiza `places` para que el marcador aparezca sin recargar.

#### 7) Menú rápido (hasta 3)

En el header:

- Se renderizan “chips” con `topThreePlaces`.
- Al tocar uno se llama `focusPlace(place)`:
  - Calcula `nextRegion`
  - `setRegion(nextRegion)`
  - `mapRef.current?.animateToRegion(nextRegion, 350)`

#### 8) Borrar lugar (touch marcador + DELETE)

En cada `Marker`:

- `onPress` abre el modal de confirmación y guarda `placeToDelete`.

Al confirmar:

```sql
DELETE FROM places WHERE id = ?;
```

Luego:

- `setPlaces(prev => prev.filter(...))` para que desaparezca del mapa.

### Manejo de errores / casos borde

- Permiso de ubicación denegado: no crashea; usa región por defecto y muestra aviso.
- Error de DB: muestra mensaje “No se pudo inicializar la base de datos.”

### Guion corto para la demo (2–3 min)

1. Abrir app y mostrar que centra el mapa (o el mensaje si no hay permiso).
2. Tap largo → escribir nombre → guardar → aparece marcador.
3. Cerrar y abrir → marcador sigue (persistencia SQLite).
4. Mostrar menú rápido y tocar un lugar para centrar el mapa.
5. Tocar un marcador → confirmar borrado → desaparece y no vuelve al reiniciar.

