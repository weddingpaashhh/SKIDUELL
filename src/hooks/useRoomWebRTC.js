import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function useRoomWebRTC(roomId, peerId, enabled = true) {
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [isCamOn, setIsCamOn] = useState(false);

  const localStreamRef = useRef(null);
  const peersRef = useRef({});
  const channelRef = useRef(null);
  const isCamOnRef = useRef(false);

  useEffect(() => {
    isCamOnRef.current = isCamOn;
  }, [isCamOn]);

  const closePeer = useCallback((targetId) => {
    if (peersRef.current[targetId]) {
      peersRef.current[targetId].close();
      delete peersRef.current[targetId];
    }
    setRemoteStreams((prev) => {
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
  }, []);

  const createPeerConnection = useCallback(
    (targetId) => {
      if (peersRef.current[targetId]) {
        peersRef.current[targetId].close();
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peersRef.current[targetId] = pc;

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current);
        });
      }

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          setRemoteStreams((prev) => ({ ...prev, [targetId]: stream }));
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && channelRef.current) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'webrtc_signal',
            payload: {
              from: peerId,
              to: targetId,
              type: 'ice-candidate',
              candidate: event.candidate,
            },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
          closePeer(targetId);
        }
      };

      return pc;
    },
    [peerId, closePeer]
  );

  const initiateOfferTo = useCallback(
    async (targetId) => {
      if (!channelRef.current || !peerId || targetId === peerId) return;
      const pc = createPeerConnection(targetId);
      const offer = await pc.createOffer({ offerToReceiveVideo: true });
      await pc.setLocalDescription(offer);

      channelRef.current.send({
        type: 'broadcast',
        event: 'webrtc_signal',
        payload: {
          from: peerId,
          to: targetId,
          type: 'offer',
          sdp: pc.localDescription,
        },
      });
    },
    [peerId, createPeerConnection]
  );

  useEffect(() => {
    if (!roomId || !peerId || !enabled) return;

    const channel = supabase.channel(`webrtc_cams_${roomId}`);
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'webrtc_signal' }, async ({ payload }) => {
        if (!payload || payload.from === peerId) return;

        // Ein Teilnehmer hat seine Cam aktiviert -> Empfänger baut Verbindung auf
        if (payload.type === 'cam-ready') {
          await initiateOfferTo(payload.from);
          return;
        }

        // Ein Teilnehmer hat seine Cam deaktiviert
        if (payload.type === 'cam-off') {
          closePeer(payload.from);
          return;
        }

        // Neu beigetretener Zuschauer bittet alle aktiven Cams um Stream
        if (payload.type === 'request-streams') {
          if (isCamOnRef.current && localStreamRef.current) {
            await initiateOfferTo(payload.from);
          }
          return;
        }

        if (payload.to !== peerId) return;

        if (payload.type === 'offer') {
          const pc = createPeerConnection(payload.from);
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          channel.send({
            type: 'broadcast',
            event: 'webrtc_signal',
            payload: {
              from: peerId,
              to: payload.from,
              type: 'answer',
              sdp: pc.localDescription,
            },
          });
        } else if (payload.type === 'answer') {
          const pc = peersRef.current[payload.from];
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          }
        } else if (payload.type === 'ice-candidate') {
          const pc = peersRef.current[payload.from];
          if (pc && payload.candidate) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } catch {
              // Ignorieren bei Race-Conditions
            }
          }
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'webrtc_signal',
            payload: { from: peerId, type: 'request-streams' },
          });
        }
      });

    return () => {
      Object.keys(peersRef.current).forEach(closePeer);
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomId, peerId, enabled, createPeerConnection, initiateOfferTo, closePeer]);

  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 480, max: 640 },
          height: { ideal: 270, max: 360 },
          frameRate: { ideal: 20, max: 24 },
          facingMode: 'user',
        },
        audio: false,
      });

      localStreamRef.current = stream;
      setLocalStream(stream);
      setIsCamOn(true);

      if (channelRef.current) {
        channelRef.current.send({
          type: 'broadcast',
          event: 'webrtc_signal',
          payload: { from: peerId, type: 'cam-ready' },
        });
      }
    } catch (err) {
      alert('Kamera konnte nicht gestartet werden: ' + err.message);
    }
  }, [peerId]);

  const stopCamera = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setIsCamOn(false);

    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'webrtc_signal',
        payload: { from: peerId, type: 'cam-off' },
      });
    }
  }, [peerId]);

  const toggleCamera = useCallback(() => {
    if (isCamOnRef.current) {
      stopCamera();
    } else {
      startCamera();
    }
  }, [startCamera, stopCamera]);

  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  return {
    localStream,
    remoteStreams,
    isCamOn,
    toggleCamera,
  };
}