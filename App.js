/*
  Mis Lugares Favoritos (Quiz Opción 1)
  Flujo general:
  1) Al iniciar: abre SQLite, crea la tabla si no existe y carga lugares guardados.
  2) Solicita permisos de ubicación y centra el mapa en la ubicación actual (o usa una región por defecto si se deniega).
  3) Tap largo en el mapa: abre un modal para nombrar el lugar y lo guarda en SQLite.
  4) Muestra lugares como marcadores (Marker) y persisten entre reinicios.
  5) Menú rápido: muestra hasta 3 lugares recientes y al tocarlos centra el mapa.
  6) Borrado: al tocar un marcador se abre confirmación y al aceptar se elimina de SQLite.
*/
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import * as SQLite from 'expo-sqlite';
import MapView, { Marker } from 'react-native-maps';

export default function App() {
  // Estado de inicialización de SQLite. Hasta que sea true no renderizamos el mapa.
  const [dbReady, setDbReady] = useState(false);

  // Referencias a objetos que no queremos en el estado (no deben re-renderizar por sí mismos).
  const dbRef = useRef(null);
  const mapRef = useRef(null);
  const markerRefs = useRef(new Map());

  // Permiso de ubicación y región actual del mapa (controlada por "region").
  const [locationPermissionStatus, setLocationPermissionStatus] = useState(null);
  const [region, setRegion] = useState(null);

  // Lugares cargados desde SQLite y/o agregados por el usuario en esta sesión.
  const [places, setPlaces] = useState([]);

  // Modal para crear un lugar nuevo al hacer tap largo.
  const [modalVisible, setModalVisible] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCoordinate, setDraftCoordinate] = useState(null);

  // Modal para confirmar borrado.
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [placeToDelete, setPlaceToDelete] = useState(null);

  const [activeTab, setActiveTab] = useState('mapa');

  // Mensajes de error simples 
  const [errorMessage, setErrorMessage] = useState('');

  // Labels derivados del estado: no se guardan en DB, solo se calculan para UI.
  const placesCountLabel = useMemo(() => `${places.length} lugar${places.length === 1 ? '' : 'es'}`, [places.length]);
  const topThreePlaces = useMemo(() => places.slice(0, 3), [places]);
  const headerTopPadding = Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 0) + 8 : 8;
  const bottomTabsBottom = Platform.OS === 'android' ? 16 : 0;

  // 1) Inicialización de SQLite: abrir DB, crear tabla si no existe y cargar lugares existentes.
  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      try {
        const db = await SQLite.openDatabaseAsync('places.db');
        if (cancelled) return;

        dbRef.current = db;
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS places (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL
          );
        `);

        if (cancelled) return;
        setDbReady(true);

        const savedPlaces = await db.getAllAsync('SELECT id, name, latitude, longitude FROM places ORDER BY id DESC;');
        if (cancelled) return;
        setPlaces(savedPlaces);
      } catch (error) {
        if (cancelled) return;
        setErrorMessage('No se pudo inicializar la base de datos.');
      }
    };

    init();

    return () => {
      cancelled = true;
    };
  }, []);

  // 2) Ubicacion: pedir permisos, obtener ubicación actual y definir la región inicial del mapa.
  useEffect(() => {
    let cancelled = false;

    const loadLocation = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;

        setLocationPermissionStatus(status);

        // Si el usuario deniega el permiso: mostramos mensaje y usamos una región por defecto.
        if (status !== 'granted') {
          setErrorMessage('Permiso de ubicación denegado. El mapa usará una ubicación por defecto.');
          setRegion({
            latitude: 9.9281,
            longitude: -84.0907,
            latitudeDelta: 0.05,
            longitudeDelta: 0.05,
          });
          return;
        }

        // Si hay permiso: tomamos la ubicación actual y centramos cerca (delta pequeño).
        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (cancelled) return;

        setRegion({
          latitude: current.coords.latitude,
          longitude: current.coords.longitude,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        });
      } catch (error) {
        if (cancelled) return;
        setErrorMessage('No se pudo obtener la ubicación actual.');
        setRegion({
          latitude: 9.9281,
          longitude: -84.0907,
          latitudeDelta: 0.05,
          longitudeDelta: 0.05,
        });
      }
    };

    loadLocation();

    return () => {
      cancelled = true;
    };
  }, []);

  // Abre/cierra el modal de creación de lugar.
  const openNewPlaceModal = (coordinate) => {
    setDraftCoordinate(coordinate);
    setDraftName('');
    setModalVisible(true);
  };

  const closeNewPlaceModal = () => {
    setModalVisible(false);
    setDraftName('');
    setDraftCoordinate(null);
  };

  // Cierra el modal de borrado y limpia la selección actual.
  const closeDeleteModal = () => {
    setDeleteModalVisible(false);
    setPlaceToDelete(null);
  };

  // Inserta un lugar en SQLite y actualiza el estado para que el marcador aparezca sin reiniciar.
  const savePlace = async () => {
    const db = dbRef.current;
    if (!db) return;
    if (!draftCoordinate) return;

    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setErrorMessage('Escribe un nombre para el lugar.');
      return;
    }

    try {
      const result = await db.runAsync(
        'INSERT INTO places (name, latitude, longitude) VALUES (?, ?, ?);',
        [trimmedName, draftCoordinate.latitude, draftCoordinate.longitude]
      );

      const newPlace = {
        id: result.lastInsertRowId,
        name: trimmedName,
        latitude: draftCoordinate.latitude,
        longitude: draftCoordinate.longitude,
      };

      setPlaces((prev) => [newPlace, ...prev]);
      closeNewPlaceModal();
    } catch (error) {
      setErrorMessage('No se pudo guardar el lugar.');
    }
  };

  // Elimina un lugar en SQLite y lo quita del estado para que desaparezca del mapa.
  const deletePlace = async () => {
    const db = dbRef.current;
    if (!db) return;
    if (!placeToDelete) return;

    try {
      await db.runAsync('DELETE FROM places WHERE id = ?;', [placeToDelete.id]);
      setPlaces((prev) => prev.filter((p) => p.id !== placeToDelete.id));
      closeDeleteModal();
    } catch (error) {
      setErrorMessage('No se pudo borrar el lugar.');
    }
  };

  // Centra el mapa en un lugar (se usa en el menú rápido).
  const focusPlace = (place) => {
    if (!place) return;

    const nextRegion = {
      latitude: place.latitude,
      longitude: place.longitude,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    };

    setRegion(nextRegion);
    mapRef.current?.animateToRegion(nextRegion, 350);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={[styles.header, { paddingTop: headerTopPadding }]}>
        <Text style={styles.title}>Mis Lugares Favoritos</Text>
        <Text style={styles.subtitle}>
          {dbReady ? placesCountLabel : 'Cargando...'}
          {locationPermissionStatus && locationPermissionStatus !== 'granted' ? ' • sin GPS' : ''}
        </Text>
        {activeTab === 'mapa' && dbReady && places.length > 0 ? (
          <View style={styles.quickMenu}>
            {topThreePlaces.map((place) => (
              <Pressable key={place.id} style={styles.quickChip} onPress={() => focusPlace(place)}>
                <Text style={styles.quickChipText} numberOfLines={1} ellipsizeMode="tail">
                  {place.name}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      {!region || !dbReady ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" />
          <Text style={styles.loadingText}>Preparando mapa...</Text>
        </View>
      ) : activeTab === 'mapa' ? (
        <MapView
          ref={mapRef}
          style={styles.map}
          region={region}
          onRegionChangeComplete={setRegion}
          showsUserLocation={locationPermissionStatus === 'granted'}
          showsMyLocationButton={locationPermissionStatus === 'granted'}
          onLongPress={(event) => openNewPlaceModal(event.nativeEvent.coordinate)}
        >
          {places.map((place) => (
            <Marker
              key={place.id}
              ref={(ref) => {
                if (ref) markerRefs.current.set(place.id, ref);
                else markerRefs.current.delete(place.id);
              }}
              coordinate={{ latitude: place.latitude, longitude: place.longitude }}
              title={place.name}
              onPress={() => {
                setPlaceToDelete(place);
                setDeleteModalVisible(true);
              }}
            />
          ))}
        </MapView>
      ) : (
        <View style={styles.savedPlacesContainer}>
          <FlatList
            data={places}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.savedPlacesList}
            ListEmptyComponent={<Text style={styles.emptyText}>Aún no hay lugares guardados.</Text>}
            renderItem={({ item }) => (
              <Pressable
                style={styles.savedPlaceRow}
                onPress={() => {
                  focusPlace(item);
                  setActiveTab('mapa');
                }}
                onLongPress={() => {
                  setPlaceToDelete(item);
                  setDeleteModalVisible(true);
                }}
              >
                <Text style={styles.savedPlaceTitle} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.savedPlaceCoords}>
                  {item.latitude.toFixed(5)}, {item.longitude.toFixed(5)}
                </Text>
              </Pressable>
            )}
          />
        </View>
      )}

      <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={closeNewPlaceModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Nuevo lugar</Text>
            {draftCoordinate ? (
              <Text style={styles.modalCoord}>
                Lat: {draftCoordinate.latitude.toFixed(5)} • Lng: {draftCoordinate.longitude.toFixed(5)}
              </Text>
            ) : null}

            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              placeholder="Nombre del lugar"
              autoFocus
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={savePlace}
            />

            <View style={styles.modalActions}>
              <Pressable style={[styles.button, styles.buttonSecondary]} onPress={closeNewPlaceModal}>
                <Text style={[styles.buttonText, styles.buttonTextSecondary]}>Cancelar</Text>
              </Pressable>
              <Pressable style={[styles.button, styles.buttonPrimary]} onPress={savePlace}>
                <Text style={[styles.buttonText, styles.buttonTextPrimary]}>Guardar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={deleteModalVisible} transparent animationType="fade" onRequestClose={closeDeleteModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Borrar lugar</Text>
            <Text style={styles.deleteMessage}>
              {placeToDelete ? `¿Borrar “${placeToDelete.name}”?` : '¿Borrar este lugar?'}
            </Text>

            <View style={styles.modalActions}>
              <Pressable style={[styles.button, styles.buttonSecondary]} onPress={closeDeleteModal}>
                <Text style={[styles.buttonText, styles.buttonTextSecondary]}>Cancelar</Text>
              </Pressable>
              <Pressable style={[styles.button, styles.buttonDanger]} onPress={deletePlace}>
                <Text style={[styles.buttonText, styles.buttonTextPrimary]}>Borrar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <View style={[styles.bottomTabs, { bottom: bottomTabsBottom }]}>
        <Pressable
          style={[styles.bottomTabItem, activeTab === 'mapa' && styles.bottomTabItemActive]}
          onPress={() => setActiveTab('mapa')}
        >
          <Text style={[styles.bottomTabText, activeTab === 'mapa' && styles.bottomTabTextActive]}>Mapa</Text>
        </Pressable>
        <Pressable
          style={[styles.bottomTabItem, activeTab === 'lugares' && styles.bottomTabItemActive]}
          onPress={() => setActiveTab('lugares')}
        >
          <Text style={[styles.bottomTabText, activeTab === 'lugares' && styles.bottomTabTextActive]}>Lugares guardados</Text>
        </Pressable>
      </View>

      {errorMessage ? (
        <Pressable style={styles.toast} onPress={() => setErrorMessage('')}>
          <Text style={styles.toastText}>{errorMessage}</Text>
        </Pressable>
      ) : null}

      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111',
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    color: '#666',
  },
  quickMenu: {
    marginTop: 10,
    flexDirection: 'row',
    gap: 8,
  },
  quickChip: {
    flex: 1,
    backgroundColor: '#f2f2f2',
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  quickChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111',
    textAlign: 'center',
  },
  map: {
    flex: 1,
  },
  savedPlacesContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  savedPlacesList: {
    padding: 14,
    paddingBottom: 140,
  },
  savedPlaceRow: {
    backgroundColor: '#f7f7f7',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 10,
  },
  savedPlaceTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111',
  },
  savedPlaceCoords: {
    marginTop: 4,
    fontSize: 12,
    color: '#666',
  },
  emptyText: {
    marginTop: 20,
    textAlign: 'center',
    color: '#666',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  loadingText: {
    marginTop: 10,
    color: '#444',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111',
  },
  modalCoord: {
    marginTop: 6,
    fontSize: 12,
    color: '#666',
  },
  deleteMessage: {
    marginTop: 10,
    fontSize: 14,
    color: '#111',
  },
  input: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  modalActions: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
  button: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  buttonPrimary: {
    backgroundColor: '#111',
  },
  buttonDanger: {
    backgroundColor: '#b91c1c',
  },
  buttonSecondary: {
    backgroundColor: '#f2f2f2',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  buttonTextPrimary: {
    color: '#fff',
  },
  buttonTextSecondary: {
    color: '#111',
  },
  bottomTabs: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ddd',
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 10,
  },
  bottomTabItem: {
    flex: 1,
    backgroundColor: '#f2f2f2',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  bottomTabItemActive: {
    backgroundColor: '#111',
  },
  bottomTabText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#333',
  },
  bottomTabTextActive: {
    color: '#fff',
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 96,
    backgroundColor: '#111',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  toastText: {
    color: '#fff',
    fontSize: 13,
    textAlign: 'center',
  },
});
