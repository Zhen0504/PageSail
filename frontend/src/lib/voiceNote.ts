export type ParsedVoiceNote = {
  durationSec: number | null;
  audioUrl: string | null;
  note: string | null;
  transcript: string;
  aiSummary: string | null;
  body: string;
};

const DURATION_PATTERN = /^录制时长：\s*(\d+)\s*秒\s*$/;
const AUDIO_URL_PATTERN = /^原始语音：\s*(https?:\/\/\S+)\s*$/;

export const parseVoiceNoteContent = (rawContent: string): ParsedVoiceNote => {
  const normalized = rawContent.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return {
      durationSec: null,
      audioUrl: null,
      note: null,
      transcript: '',
      aiSummary: null,
      body: '',
    };
  }

  const lines = normalized.split('\n');
  let durationSec: number | null = null;
  let audioUrl: string | null = null;
  let note: string | null = null;
  let aiSummary: string | null = null;
  const transcriptLines: string[] = [];
  let section: 'meta' | 'transcript' | 'summary' | 'note' = 'meta';
  const summaryLines: string[] = [];
  const noteLines: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) {
      if (section === 'transcript') {
        transcriptLines.push(lines[index]);
      } else if (section === 'summary') {
        summaryLines.push(lines[index]);
      } else if (section === 'note') {
        noteLines.push(lines[index]);
      }
      continue;
    }

    if (line === '【语音速记】') {
      continue;
    }

    const durationMatch = line.match(DURATION_PATTERN);
    if (durationMatch) {
      durationSec = Number(durationMatch[1]);
      continue;
    }

    const audioUrlMatch = line.match(AUDIO_URL_PATTERN);
    if (audioUrlMatch) {
      audioUrl = audioUrlMatch[1];
      continue;
    }

    if (line === '【ASR转写】') {
      section = 'transcript';
      continue;
    }

    if (line === '【AI总结】') {
      section = 'summary';
      continue;
    }

    if (line === '补充说明：') {
      section = 'note';
      continue;
    }

    if (section === 'summary') {
      summaryLines.push(lines[index]);
    } else if (section === 'note') {
      noteLines.push(lines[index]);
    } else {
      transcriptLines.push(lines[index]);
    }
  }

  const transcript = transcriptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  aiSummary = summaryLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() || null;
  note = noteLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() || note;
  const body = transcript;
  return {
    durationSec,
    audioUrl,
    note,
    transcript,
    aiSummary,
    body,
  };
};

export const formatVoiceNoteDuration = (durationSec: number | null): string => {
  if (!durationSec || durationSec <= 0) {
    return '时长未记录';
  }
  const minutes = Math.floor(durationSec / 60);
  const seconds = durationSec % 60;
  if (minutes <= 0) {
    return `${seconds} 秒`;
  }
  return `${minutes} 分 ${seconds.toString().padStart(2, '0')} 秒`;
};
