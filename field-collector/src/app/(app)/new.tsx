import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import MapView, { Circle, Marker, type LatLng } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, colors, Field, styles } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { rankedCrops, refreshCropCache, type RankedCrop } from '../../lib/crops';
import { insertObservation } from '../../lib/db';
import { captureHighPrecisionFix, distanceMetres, type GpsFix } from '../../lib/gps';
import { persistPhoto } from '../../lib/photos';
import { notifyDataChanged, syncNow } from '../../lib/sync';

export default function NewRecord() {
  const { session } = useAuth();
  const userId = session!.user.id;
  // The id is created now so the photo file and the server row share it.
  const [id] = useState(() => Crypto.randomUUID());

  const [crops, setCrops] = useState<RankedCrop[]>([]);
  const [cropId, setCropId] = useState<number | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<string | null>(null);

  const [fix, setFix] = useState<GpsFix | null>(null);
  const [fixLive, setFixLive] = useState<GpsFix | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [point, setPoint] = useState<LatLng | null>(null);

  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Show the cached list at once, then refresh it if we are online.
    void rankedCrops(userId).then(setCrops);
    void refreshCropCache(userId).then(async (ok) => {
      if (ok) setCrops(await rankedCrops(userId));
    });
  }, [userId]);

  async function measureGps() {
    setGpsBusy(true);
    setGpsError(null);
    setFixLive(null);
    try {
      const f = await captureHighPrecisionFix({ onProgress: setFixLive });
      setFix(f);
      setPoint({ latitude: f.latitude, longitude: f.longitude });
    } catch (e) {
      setGpsError(e instanceof Error ? e.message : String(e));
    } finally {
      setGpsBusy(false);
    }
  }

  function onPhotoTaken(uri: string) {
    setPhotoUri(uri);
    setCapturedAt(new Date().toISOString());
    setCameraOpen(false);
    // Location is taken automatically right after the picture.
    if (!fix && !gpsBusy) void measureGps();
  }

  const moved = fix && point ? distanceMetres(fix, point) : 0;
  const canSubmit = cropId != null && photoUri && fix && point && !gpsBusy;

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const crop = crops.find((c) => c.id === cropId)!;
      const storedUri = persistPhoto(photoUri, id);
      await insertObservation({
        id,
        user_id: userId,
        crop_type_id: crop.id,
        crop_name: crop.name,
        photo_uri: storedUri,
        latitude: point.latitude,
        longitude: point.longitude,
        gps_latitude: fix.latitude,
        gps_longitude: fix.longitude,
        gps_accuracy_m: fix.accuracy,
        gps_altitude_m: fix.altitude,
        gps_samples: fix.samples,
        adjusted: moved > 0.05 ? 1 : 0,
        notes: notes.trim() || null,
        captured_at: capturedAt ?? new Date().toISOString(),
      });
      notifyDataChanged();
      void syncNow(); // uploads now if online, otherwise later
      router.back();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const shownFix = fix ?? fixLive;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card title="1. Crop type">
        {crops.length === 0 ? (
          <Text style={styles.muted}>
            The crop list downloads the first time you are online. Connect once and reopen this form.
          </Text>
        ) : (
          <>
            <Text style={styles.muted}>
              {crops[0].mode === 'personal' ? 'Sorted by what you record most.' : 'Sorted by the most recorded crops.'}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {crops.map((c) => {
                const selected = c.id === cropId;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCropId(c.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={{
                      paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primary : colors.card,
                    }}
                  >
                    <Text style={{ color: selected ? colors.primaryText : colors.text, fontWeight: '600' }}>{c.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </Card>

      <Card title="2. Photo">
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: 8 }} />
        ) : null}
        <Button
          title={photoUri ? 'Retake photo' : 'Take photo'}
          variant={photoUri ? 'secondary' : 'primary'}
          onPress={() => setCameraOpen(true)}
        />
      </Card>

      <Card title="3. Location">
        {gpsBusy ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.body}>
              Getting a precise fix… {fixLive ? `±${fixLive.accuracy?.toFixed(1)} m from ${fixLive.samples} readings` : 'waiting for satellites'}
            </Text>
          </View>
        ) : null}
        {gpsError ? <Text style={styles.error}>{gpsError}</Text> : null}
        {!photoUri && !fix && !gpsBusy ? (
          <Text style={styles.muted}>The location is recorded automatically after you take the photo.</Text>
        ) : null}

        {shownFix && point ? (
          <>
            <Text style={styles.muted}>
              GPS ±{fix?.accuracy?.toFixed(1) ?? '?'} m ({fix?.samples ?? 0} readings averaged). Drag the pin, or tap the map, to correct it.
            </Text>
            <MapView
              style={{ width: '100%', height: 300, borderRadius: 8 }}
              mapType="hybrid"
              initialRegion={{ ...point, latitudeDelta: 0.002, longitudeDelta: 0.002 }}
              onPress={(e) => setPoint(e.nativeEvent.coordinate)}
              showsUserLocation
            >
              {fix?.accuracy ? (
                <Circle
                  center={{ latitude: fix.latitude, longitude: fix.longitude }}
                  radius={fix.accuracy}
                  strokeColor="rgba(255,255,255,0.9)"
                  fillColor="rgba(47,107,47,0.25)"
                />
              ) : null}
              <Marker coordinate={point} draggable onDragEnd={(e) => setPoint(e.nativeEvent.coordinate)} />
            </MapView>
            <Text style={styles.body}>
              {point.latitude.toFixed(7)}, {point.longitude.toFixed(7)}
              {moved > 0.05 ? `  ·  moved ${moved.toFixed(1)} m from GPS` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {moved > 0.05 && fix ? (
                <View style={{ flex: 1 }}>
                  <Button title="Reset pin" variant="secondary" onPress={() => setPoint({ latitude: fix.latitude, longitude: fix.longitude })} />
                </View>
              ) : null}
              <View style={{ flex: 1 }}>
                <Button title="Measure again" variant="secondary" onPress={measureGps} disabled={gpsBusy} />
              </View>
            </View>
          </>
        ) : photoUri && !gpsBusy ? (
          <Button title="Get location" onPress={measureGps} />
        ) : null}
      </Card>

      <Card title="Notes (optional)">
        <Field label="" value={notes} onChangeText={setNotes} multiline placeholder="Growth stage, field condition…" />
      </Card>

      <Button title="Submit" onPress={submit} loading={saving} disabled={!canSubmit} />
      <Text style={[styles.muted, { textAlign: 'center' }]}>Saved on this phone first, uploaded when there is internet.</Text>

      <CameraModal visible={cameraOpen} onClose={() => setCameraOpen(false)} onTaken={onPhotoTaken} />
    </ScrollView>
  );
}

function CameraModal({ visible, onClose, onTaken }: { visible: boolean; onClose: () => void; onTaken: (uri: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const ref = useRef<CameraView>(null);
  const [busy, setBusy] = useState(false);

  async function shoot() {
    if (!ref.current || busy) return;
    setBusy(true);
    try {
      const pic = await ref.current.takePictureAsync({ quality: 0.7, exif: true });
      if (pic?.uri) onTaken(pic.uri);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
        {!permission ? null : !permission.granted ? (
          <View style={[styles.content, { flex: 1, justifyContent: 'center' }]}>
            <Text style={[styles.body, { color: '#fff' }]}>Camera access is needed to photograph the field.</Text>
            <Button title="Allow camera" onPress={requestPermission} />
            <Button title="Cancel" variant="secondary" onPress={onClose} />
          </View>
        ) : (
          <>
            <CameraView ref={ref} style={{ flex: 1 }} facing="back" />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 24 }}>
              <Pressable onPress={onClose} hitSlop={12}>
                <Text style={{ color: '#fff', fontSize: 16 }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={shoot}
                accessibilityLabel="Take photo"
                style={{ width: 72, height: 72, borderRadius: 36, borderWidth: 5, borderColor: '#fff', backgroundColor: busy ? '#888' : '#ddd' }}
              />
              <View style={{ width: 50 }} />
            </View>
          </>
        )}
      </SafeAreaView>
    </Modal>
  );
}
