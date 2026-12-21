import { useState, useRef, useEffect } from 'react';
import { Upload, Play, Pause, RefreshCw, Image as ImageIcon, BookOpen, Volume2, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { generateStoryFromImage, generateSpeech, type StoryWordCount } from './services/geminiService';

const WORD_COUNT_OPTIONS: StoryWordCount[] = [500, 1000, 1500];

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [image, setImage] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [wordCount, setWordCount] = useState<StoryWordCount>(500);
  const [story, setStory] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const processFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('請上傳圖片檔案。');
      return;
    }
    setError(null);
    setMimeType(file.type);
    const reader = new FileReader();
    reader.onload = (e) => {
      setImage(e.target?.result as string);
      setStory(null);
      setAudioUrl(null);
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleGenerate = async () => {
    if (!image) return;
    
    audioRef.current?.pause();
    setIsSpeaking(false);
    setAudioUrl(null);
    setIsGenerating(true);
    setError(null);
    try {
      const base64Data = image.split(',')[1];
      const generatedStory = await generateStoryFromImage(base64Data, mimeType, wordCount);
      setStory(generatedStory);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error && err.message ? err.message : '生成故事時發生錯誤，請重試。');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleReadAloud = async () => {
    if (!story) return;
    
    if (audioUrl) {
      if (isSpeaking) {
        audioRef.current?.pause();
        setIsSpeaking(false);
      } else {
        audioRef.current?.play();
        setIsSpeaking(true);
      }
      return;
    }

    setIsSpeaking(true);
    setError(null);
    try {
      const { audio: base64Audio, mimeType: audioMimeType } = await generateSpeech(story);
      const binaryString = atob(base64Audio);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: audioMimeType });
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      
      if (audioRef.current) {
        audioRef.current.src = url;
        await audioRef.current.play();
      }
    } catch (err) {
      console.error(err);
      setError(err instanceof Error && err.message ? err.message : '語音生成失敗。');
      setIsSpeaking(false);
    }
  };

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      const handleEnded = () => setIsSpeaking(false);
      audio.addEventListener('ended', handleEnded);
      return () => audio.removeEventListener('ended', handleEnded);
    }
  }, []);

  return (
    <div className="min-h-screen flex flex-col items-center py-12 px-4 sm:px-6 lg:px-8">
      <audio ref={audioRef} className="hidden" />
      
      {/* Header */}
      <header className="max-w-4xl w-full text-center mb-12">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold uppercase tracking-wider mb-4"
        >
          <BookOpen size={14} />
          AI 文學創作
        </motion.div>
        <motion.h1 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-5xl font-serif font-bold tracking-tight text-gray-900 mb-4"
        >
          墨影故事
        </motion.h1>
        <motion.p 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.1 }}
          className="text-lg text-gray-500 font-sans max-w-2xl mx-auto"
        >
          上傳一張影像，讓 AI 捕捉其中的靈魂，為您編織一段動人的故事開端。
        </motion.p>
      </header>

      <main className="max-w-4xl w-full grid grid-cols-1 gap-12">
        {/* Upload Section */}
        <section>
          {!image ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-gray-200 rounded-3xl p-12 flex flex-col items-center justify-center bg-white hover:border-emerald-300 hover:bg-emerald-50/30 transition-all cursor-pointer group h-80"
            >
              <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-4 group-hover:bg-emerald-100 transition-colors">
                <Upload className="text-gray-400 group-hover:text-emerald-600" />
              </div>
              <p className="text-gray-600 font-medium">點擊或拖放圖片至此</p>
              <p className="text-gray-400 text-sm mt-2">支援 JPG, PNG, WebP</p>
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileChange} 
                accept="image/*" 
                className="hidden" 
              />
            </motion.div>
          ) : (
            <div className="relative group">
              <motion.div
                layoutId="image-preview"
                className="rounded-3xl overflow-hidden shadow-2xl bg-gray-100 aspect-video relative"
              >
                <img 
                  src={image} 
                  alt="Uploaded preview" 
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4">
                  <button 
                    onClick={() => setImage(null)}
                    className="p-3 rounded-full bg-white/90 text-gray-900 hover:bg-white transition-colors shadow-lg"
                    title="重新上傳"
                  >
                    <RefreshCw size={20} />
                  </button>
                </div>
              </motion.div>
              
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-6 bg-white rounded-2xl px-6 py-5 border border-gray-100 shadow-sm max-w-md mx-auto"
              >
                <div className="flex items-center justify-between mb-3">
                  <label
                    htmlFor="word-count-slider"
                    className="text-sm font-medium text-gray-600"
                  >
                    故事字數
                  </label>
                  <span className="text-sm font-serif font-bold text-emerald-700 bg-emerald-50 px-3 py-0.5 rounded-full">
                    約 {wordCount} 字
                  </span>
                </div>
                <input
                  id="word-count-slider"
                  type="range"
                  min={500}
                  max={1500}
                  step={500}
                  value={wordCount}
                  disabled={isGenerating}
                  onChange={(e) => setWordCount(Number(e.target.value) as StoryWordCount)}
                  className="w-full h-2 bg-gray-100 rounded-lg appearance-none cursor-pointer accent-emerald-600 disabled:opacity-50"
                />
                <div className="flex justify-between mt-2 text-xs font-medium">
                  {WORD_COUNT_OPTIONS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => setWordCount(count)}
                      className={cn(
                        "transition-colors px-1 py-0.5 rounded cursor-pointer disabled:cursor-not-allowed",
                        wordCount === count
                          ? "text-emerald-700 font-semibold"
                          : "text-gray-400 hover:text-gray-600"
                      )}
                    >
                      {count} 字
                    </button>
                  ))}
                </div>
              </motion.div>

              {!story && !isGenerating && (
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-6 flex justify-center"
                >
                  <button
                    onClick={handleGenerate}
                    className="px-8 py-4 bg-gray-900 text-white rounded-full font-semibold hover:bg-gray-800 transition-all shadow-xl flex items-center gap-2 group"
                  >
                    <ImageIcon size={18} className="group-hover:scale-110 transition-transform" />
                    開始編織故事
                  </button>
                </motion.div>
              )}
            </div>
          )}
        </section>

        {/* Story Section */}
        <AnimatePresence mode="wait">
          {(isGenerating || story) && (
            <motion.section
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="bg-white rounded-[2rem] p-8 md:p-12 shadow-sm border border-gray-100 relative overflow-hidden"
            >
              {isGenerating ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <Loader2 className="animate-spin text-emerald-600 mb-4" size={32} />
                  <p className="text-gray-500 font-serif italic text-lg animate-pulse">
                    正在捕捉影像中的氛圍...
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex justify-between items-center mb-8">
                    <div className="flex items-center gap-2 text-gray-400 text-sm font-medium uppercase tracking-widest">
                      <div className="w-8 h-[1px] bg-gray-200" />
                      故事開篇
                    </div>
                    <button
                      onClick={handleReadAloud}
                      disabled={isGenerating}
                      className={cn(
                        "flex items-center gap-2 px-4 py-2 rounded-full transition-all text-sm font-medium",
                        isSpeaking 
                          ? "bg-emerald-100 text-emerald-700" 
                          : "bg-gray-50 text-gray-600 hover:bg-gray-100"
                      )}
                    >
                      {isSpeaking ? <Pause size={16} /> : <Volume2 size={16} />}
                      {isSpeaking ? "正在朗讀" : "朗讀故事"}
                    </button>
                  </div>
                  
                  <div className="markdown-body">
                    <Markdown>{story}</Markdown>
                  </div>

                  <div className="mt-12 pt-8 border-t border-gray-50 flex justify-center">
                    <button
                      onClick={() => {
                        setStory(null);
                        setAudioUrl(null);
                        handleGenerate();
                      }}
                      className="text-gray-400 hover:text-gray-600 transition-colors flex items-center gap-2 text-sm font-medium"
                    >
                      <RefreshCw size={14} />
                      重新生成一段不同的故事
                    </button>
                  </div>
                </>
              )}
            </motion.section>
          )}
        </AnimatePresence>

        {error && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="p-4 bg-red-50 text-red-600 rounded-2xl text-center text-sm font-medium"
          >
            {error}
          </motion.div>
        )}
      </main>

      <footer className="mt-24 text-gray-400 text-xs font-sans tracking-widest uppercase">
        &copy; {new Date().getFullYear()} 墨影故事 &middot; 由 Gemini AI 驅動
      </footer>
    </div>
  );
}
