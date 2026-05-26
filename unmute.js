/**
 * @file unmute.js
 * @author Spencer Evans evans.spencer@gmail.com
 *
 * unmute is a disgusting hack that helps..
 * 	1) automatically resume web audio contexts on user interaction
 * 	2) automatically pause and resume web audio when the page is hidden.
 * 	3) ios only: web audio play on the media channel rather than the ringer channel
 * 	4) ios only: disable the media playback widget and airplay when:
 *
 * WebAudio is automatically resumed by checking context state and resuming whenever possible.
 *
 * WebAudio pausing is accomplished by watching the page visibility API. When on iOS, page focus
 * is also used to determine if the page is in the foreground because Apple's page vis api implementation is buggy.
 *
 * iOS Only: Forcing WebAudio onto the media channel (instead of the ringer channel) works by playing
 * a short, high-quality, silent html audio track continuously when web audio is playing.
 *
 * iOS Only: Hiding the media playback widgets on iOS is accomplished by completely nuking the silent
 * html audio track whenever the app isn't in the foreground.
 *
 * iOS detection is done by looking at the user agent for iPhone, iPod, iPad. This detects the phones fine, but
 * apple likes to pretend their new iPads are computers (lol right..). Newer iPads are detected by finding
 * mac osx in the user agent and then checking for touch support by testing navigator.maxTouchPoints > 0.
 */

function unmute(context, allowBackgroundPlayback, forceIOSBehavior) {
    if (allowBackgroundPlayback === void 0) { allowBackgroundPlayback = false; }
    if (forceIOSBehavior === void 0) { forceIOSBehavior = false; }
    
    // Determine the page visibility api
    var pageVisibilityAPI;
    if (document.hidden !== undefined)
        pageVisibilityAPI = { hidden: "hidden", visibilitychange: "visibilitychange" };
    else if (document.webkitHidden !== undefined)
        pageVisibilityAPI = { hidden: "webkitHidden", visibilitychange: "webkitvisibilitychange" };
    else if (document.mozHidden !== undefined)
        pageVisibilityAPI = { hidden: "mozHidden", visibilitychange: "mozvisibilitychange" };
    else if (document.msHidden !== undefined)
        pageVisibilityAPI = { hidden: "msHidden", visibilitychange: "msvisibilitychange" };
        
    // Helpers to add/remove event listeners
    function addEventListeners(target, events, handler, capture, passive) { 
        for (var i = 0; i < events.length; ++i)
            target.addEventListener(events[i], handler, { capture: capture, passive: passive }); 
    }
    function removeEventListeners(target, events, handler, capture, passive) { 
        for (var i = 0; i < events.length; ++i)
            target.removeEventListener(events[i], handler, { capture: capture, passive: passive }); 
    }
    
    function noop() { }
    
    // iOS Detection
    var ua = navigator.userAgent.toLowerCase();
    var isIOS = (forceIOSBehavior ||
        (ua.indexOf("iphone") >= 0 && ua.indexOf("like iphone") < 0) ||
        (ua.indexOf("ipad") >= 0 && ua.indexOf("like ipad") < 0) ||
        (ua.indexOf("ipod") >= 0 && ua.indexOf("like ipod") < 0) ||
        (ua.indexOf("mac os x") >= 0 && navigator.maxTouchPoints > 0)
    );
    
    var allowPlayback = true; // Assume page is visible and focused by default
    
    function updatePlaybackState() {
        var shouldAllowPlayback = (allowBackgroundPlayback || (
            (!pageVisibilityAPI || !document[pageVisibilityAPI.hidden]) &&
            (!isIOS || document.hasFocus())
        ) ? true : false);
        
        if (shouldAllowPlayback !== allowPlayback) {
            allowPlayback = shouldAllowPlayback;
            updateChannelState(false);
            updateContextState();
        }
    }
    
    function doc_visChange() {
        updatePlaybackState();
    }
    
    if (pageVisibilityAPI)
        addEventListeners(document, [pageVisibilityAPI.visibilitychange], doc_visChange, true, true);
        
    function win_focusChange(evt) {
        if (evt && evt.target !== window)
            return;
        updatePlaybackState();
    }
    
    if (isIOS)
        addEventListeners(window, ["focus", "blur"], win_focusChange, true, true);
        
    function updateContextState() {
        if (allowPlayback) {
            if (context.state !== "running" && context.state !== "closed") {
                if (hasMediaPlaybackEventOccurred) {
                    var p = context.resume();
                    if (p)
                        p.then(noop, noop).catch(noop);
                }
            }
        }
        else {
            if (context.state === "running") {
                var p = context.suspend();
                if (p)
                    p.then(noop, noop).catch(noop);
            }
        }
    }
    
    function context_statechange(evt) {
        if (!evt || !evt.unmute_handled) {
            evt.unmute_handled = true;
            updateContextState();
        }
    }
    
    addEventListeners(context, ["statechange"], context_statechange, true, true);
    if (!context.onstatechange)
        context.onstatechange = context_statechange;
        
    var channelTag = null;
    
    function huffman(count, repeatStr) { 
        var e = repeatStr; 
        for (; count > 1; count--)
            e += repeatStr; 
        return e; 
    }
    
    var silence = "data:audio/mpeg;base64,//uQx" + huffman(23, "A") + "WGluZwAAAA8AAAACAAACcQCA" + huffman(16, "gICA") + huffman(66, "/") + "8AAABhTEFNRTMuMTAwA8MAAAAAAAAAABQgJAUHQQAB9AAAAnGMHkkI" + huffman(320, "A") + "//sQxAADgnABGiAAQBCqgCRMAAgEAH" + huffman(15, "/") + "7+n/9FTuQsQH//////2NG0jWUGlio5gLQTOtIoeR2WX////X4s9Atb/JRVCbBUpeRUq" + huffman(18, "/") + "9RUi0f2jn/+xDECgPCjAEQAABN4AAANIAAAAQVTEFNRTMuMTAw" + huffman(97, "V") + "Q==";
    
    function updateChannelState(isMediaPlaybackEvent) {
        if (isIOS) {
            if (allowPlayback) {
                if (isMediaPlaybackEvent) {
                    if (!channelTag) {
                        var tmp = document.createElement("div");
                        tmp.innerHTML = "<audio x-webkit-airplay='deny'></audio>";
                        channelTag = tmp.children.item(0);
                        channelTag.controls = false;
                        channelTag.disableRemotePlayback = true;
                        channelTag.preload = "auto";
                        channelTag.src = silence;
                        channelTag.loop = true;
                        channelTag.load();
                    }
                    if (channelTag.paused) {
                        var p = channelTag.play();
                        if (p)
                            p.then(noop, destroyChannelTag).catch(destroyChannelTag);
                    }
                }
            }
            else {
                destroyChannelTag();
            }
        }
    }
    
    function destroyChannelTag() {
        if (channelTag) {
            channelTag.src = "about:blank";
            channelTag.load();
            channelTag = null;
        }
    }
    
    var mediaPlaybackEvents = ["click", "contextmenu", "auxclick", "dblclick", "mousedown", "mouseup", "touchend", "keydown", "keyup"];
    var hasMediaPlaybackEventOccurred = false;
    
    function win_mediaPlaybackEvent() {
        hasMediaPlaybackEventOccurred = true;
        updateChannelState(true);
        updateContextState();
    }
    
    addEventListeners(window, mediaPlaybackEvents, win_mediaPlaybackEvent, true, true);
    
    return {
        dispose: function () {
            destroyChannelTag();
            if (pageVisibilityAPI)
                removeEventListeners(document, [pageVisibilityAPI.visibilitychange], doc_visChange, true, true);
            if (isIOS)
                removeEventListeners(window, ["focus", "blur"], win_focusChange, true, true);
            removeEventListeners(window, mediaPlaybackEvents, win_mediaPlaybackEvent, true, true);
            removeEventListeners(context, ["statechange"], context_statechange, true, true);
            if (context.onstatechange === context_statechange)
                context.onstatechange = null;
        }
    };
}
