type ReplyPreviewProps={title:string;text:string;mine:boolean;onJump?:()=>void}

export function ChatReplyPreview({title,text,mine,onJump}:ReplyPreviewProps){
  const tone=mine?'border-white/70 bg-white/10':'border-violet-500 bg-muted/60'
  return onJump
    ?<button type="button" onClick={onJump} className={`mb-2 block w-full rounded-xl border-l-4 px-3 py-2 text-left text-xs ${tone}`}>
      <span className="block font-bold">{title}</span>
      <span data-no-translate className="mt-0.5 block max-w-full truncate opacity-80">{text.slice(0,160)}</span>
    </button>
    :<details data-original-reply-preview className={`mb-2 rounded-xl border-l-4 px-3 py-2 text-xs ${tone}`}>
      <summary className="cursor-pointer break-words font-bold">{title}</summary>
      <p data-no-translate className="mt-1 whitespace-pre-wrap break-words">{text}</p>
    </details>
}
