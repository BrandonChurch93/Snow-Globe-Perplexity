/* The player of the review page.

   Before a press nothing of the film is fetched. The first press asks the host once for the film, from its
   first byte, as a request for part of the file.
   - The host answers with part of the file (206): the request is ended and the film's address goes to the
     video element, which starts as soon as it has enough and can jump to any place.
   - The host answers with the whole file (200): the same answer is read to its end, the share that has
     arrived is shown as a whole number, and the film plays from memory.
   - The page cannot ask in this way: the video element gets the film's address as it is.

   The page plays the film without this script too: its cover is then the summary of a details element,
   and a press on it shows the film with the browser's own controls. This script takes that ground away
   and puts the button in its place. Where a press came before the script, that film stands in sight and
   is left as it is.

   The syntax is kept old on purpose, so that a browser without these means still reads the script. */
(function () {
  'use strict'

  /* The cover's picture. While it is under way, the small copy written into the page stands alone, and the
     picture comes in one step once it is whole and decoded. A picture that stands whole already is not
     touched. One that cannot be drawn whole stays away, and the small copy stays. */
  var picture = document.getElementById('poster')

  function unveil() {
    picture.removeEventListener('load', arrived)
    picture.className = ''
  }

  function arrived() {
    if (picture.decode) picture.decode().then(unveil, function () {})
    else unveil()
  }

  /* A script that comes late may find a part of the picture drawn. That part is not taken away again: the
     picture then comes as the browser draws it. Late means that the picture has begun to arrive and that
     the page has stood on the screen for more than a second. */
  function late() {
    if (!(picture.naturalWidth > 0)) return false
    try {
      var marks = performance.getEntriesByType('paint')
      for (var i = 0; i < marks.length; i++) {
        if (marks[i].name === 'first-contentful-paint') return performance.now() - marks[i].startTime > 1000
      }
    } catch (e) {}
    return false
  }

  if (picture && !(picture.complete && picture.naturalWidth > 0) && !late()) {
    picture.className = 'held'
    picture.addEventListener('load', arrived)
  }

  var player = document.getElementById('player')
  var video = document.getElementById('film')
  var cover = document.getElementById('cover')
  var status = document.getElementById('status')
  var bar = document.getElementById('bar')
  var say = document.getElementById('say')
  var ground = document.getElementById('ground')
  var plain = document.getElementById('plain')
  if (!player || !video || !cover || !status || !bar) return
  /* A press came before this script: the film stands in sight with the browser's own controls, and stays so. */
  if (ground && ground.open) return

  var words = {
    cover: player.getAttribute('data-cover') || '',
    loading: player.getAttribute('data-loading') || '',
    failed: player.getAttribute('data-failed') || ''
  }

  /* A load that brings no byte for this long counts as failed. */
  var IDLE = 45000
  /* The whole file is gathered in parts of this size, so that the script holds little of it at a time. */
  var PART = 8 * 1024 * 1024

  var run = 0 /* counts loads, so that a late answer to an older load is dropped */
  var request = null /* ends the request that is under way */
  var held = '' /* the address of the film held in memory */
  var watch = 0

  /* Phones, by the shorter side of the screen, and browsers that ask to save data get the 720p copy. */
  function pick() {
    var s = window.screen || {}
    var short = Math.min(s.width || 99999, s.height || 99999)
    var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection
    var save = !!(c && c.saveData)
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-data: reduce)').matches) save = true
    } catch (e) {}
    var small = short <= 480 || save
    return {
      src: player.getAttribute(small ? 'data-small' : 'data-film'),
      bytes: Number(player.getAttribute(small ? 'data-small-bytes' : 'data-film-bytes')) || 0
    }
  }

  function show(state, share) {
    var loading = state === 'loading'
    var playing = state === 'playing'
    player.setAttribute('data-state', state)
    if (loading) {
      status.textContent = share === null ? words.loading : words.loading + ' \u00b7 ' + share + '%'
      bar.style.transform = 'scaleX(' + (share === null ? 0 : share / 100) + ')'
      cover.setAttribute('aria-disabled', 'true')
    } else {
      status.textContent = state === 'failed' ? words.failed : words.cover
      bar.style.transform = 'scaleX(0)'
      cover.removeAttribute('aria-disabled')
    }
    if (say) {
      var line = loading ? words.loading : state === 'failed' ? words.failed : ''
      if (say.textContent !== line) say.textContent = line
    }
    /* Until it plays, the video element lies under the poster, without controls and out of reach of keys. */
    if (playing) {
      var here = document.activeElement === cover
      video.controls = true
      video.removeAttribute('aria-hidden')
      video.removeAttribute('tabindex')
      cover.hidden = true
      if (here) {
        try {
          video.focus({ preventScroll: true })
        } catch (e) {}
      }
    } else {
      video.controls = false
      video.setAttribute('aria-hidden', 'true')
      video.setAttribute('tabindex', '-1')
      cover.hidden = false
    }
  }

  function arm(mine) {
    clearTimeout(watch)
    watch = setTimeout(function () {
      if (mine === run) fail()
    }, IDLE)
  }

  function disarm() {
    clearTimeout(watch)
    watch = 0
  }

  function end() {
    if (request) {
      try {
        request.abort()
      } catch (e) {}
      request = null
    }
  }

  function drop() {
    if (held) {
      try {
        URL.revokeObjectURL(held)
      } catch (e) {}
      held = ''
    }
  }

  function empty() {
    try {
      video.pause()
      video.removeAttribute('src')
      video.load()
    } catch (e) {}
  }

  function fail() {
    run++
    disarm()
    end()
    empty()
    drop()
    show('failed', null)
  }

  /* Starts the film at this address. A browser that will not start it after the wait leaves the cover up,
     with the play mark, and the next press starts it at once. */
  function play(address, mine) {
    var answer
    if (address) video.src = address
    try {
      answer = video.play()
    } catch (e) {
      fail()
      return
    }
    if (!answer || !answer.then) {
      disarm()
      show('playing', null)
      return
    }
    answer.then(
      function () {
        if (mine !== run) return
        disarm()
        show('playing', null)
      },
      function (why) {
        if (mine !== run) return
        if (why && why.name === 'NotAllowedError') {
          disarm()
          show('ready', null)
        } else if (!why || why.name !== 'AbortError') {
          fail()
        }
      }
    )
  }

  /* Reads the whole answer, counts what has arrived, and plays the film from memory. */
  function whole(answer, film, mine) {
    var total = film.bytes || Number(answer.headers.get('Content-Length')) || 0
    var reader = answer.body.getReader()
    var parts = []
    var part = []
    var size = 0
    var got = 0
    var shown = -1

    function count() {
      if (!total) return
      var share = Math.min(99, Math.floor((got / total) * 100))
      if (share !== shown) {
        shown = share
        show('loading', share)
      }
    }

    function next() {
      return reader.read().then(function (step) {
        if (mine !== run) {
          try {
            reader.cancel()
          } catch (e) {}
          return
        }
        if (step.done) {
          disarm()
          request = null
          if (total && got !== total) throw new Error('The film arrived short.')
          if (part.length) parts.push(new Blob(part))
          held = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }))
          show('loading', 100)
          play(held, mine)
          return
        }
        arm(mine)
        got += step.value.byteLength
        size += step.value.byteLength
        part.push(step.value)
        if (size >= PART) {
          parts.push(new Blob(part))
          part = []
          size = 0
        }
        count()
        return next()
      })
    }

    count()
    return next()
  }

  function start() {
    var mine = ++run
    var film = pick()
    end()
    drop()
    /* Called inside the press, with nothing to load yet: a browser that ties sound to a press then lets
       this same element start the film after the wait. */
    empty()
    show('loading', null)
    arm(mine)

    var can =
      window.fetch && window.AbortController && window.ReadableStream && window.Blob && window.URL && URL.createObjectURL
    if (!can) {
      play(film.src, mine)
      return
    }

    var asked = new AbortController()
    var answered = false
    request = asked
    fetch(film.src, { headers: { Range: 'bytes=0-' }, cache: 'no-store', signal: asked.signal })
      .then(function (answer) {
        answered = true
        if (mine !== run) {
          asked.abort()
          return
        }
        if (answer.status === 206 || (answer.status === 200 && !(answer.body && answer.body.getReader))) {
          asked.abort()
          if (request === asked) request = null
          arm(mine)
          play(film.src, mine)
          return
        }
        if (answer.status !== 200) throw new Error('The host answered ' + answer.status + '.')
        return whole(answer, film, mine)
      })
      .catch(function () {
        if (mine !== run) return
        if (answered) {
          fail()
          return
        }
        /* The page could not ask in this way at all: the video element gets the address as it is. */
        if (request === asked) request = null
        arm(mine)
        play(film.src, mine)
      })
  }

  cover.addEventListener('click', function () {
    var state = player.getAttribute('data-state')
    if (state === 'loading') return
    if (state === 'ready') {
      play('', run)
      return
    }
    start()
  })

  /* While the video element loads the film by itself, each sign of life sets the watch anew. */
  var signs = ['loadstart', 'progress', 'loadedmetadata', 'loadeddata', 'canplay']
  for (var i = 0; i < signs.length; i++) {
    video.addEventListener(signs[i], function () {
      if (player.getAttribute('data-state') === 'loading' && !request) arm(run)
    })
  }

  video.addEventListener('error', function () {
    var state = player.getAttribute('data-state')
    if (video.error && (state === 'loading' || state === 'playing' || state === 'ready')) fail()
  })

  /* No download control. Fullscreen is hidden only where the page's frame forbids it. */
  var allowed = document.fullscreenEnabled
  if (allowed === undefined) allowed = document.webkitFullscreenEnabled
  video.setAttribute('controlslist', allowed === false ? 'nodownload nofullscreen' : 'nodownload')

  window.addEventListener('pagehide', function (event) {
    if (!event.persisted) drop()
  })

  /* The button takes the place of the summary the page came with. Both look the same. The film that stood
     ready behind the summary goes with it. */
  function take() {
    var here = ground.contains(document.activeElement)
    if (plain && plain.parentNode) plain.parentNode.removeChild(plain)
    ground.parentNode.removeChild(ground)
    ground = null
    show('cover', null)
    if (here) {
      try {
        cover.focus({ preventScroll: true })
      } catch (e) {}
    }
  }

  /* Under a pointer, in the middle of a press or with the keyboard on it, the summary stays where it is,
     so that nothing moves under the visitor. Its next press starts the film as the button would. */
  var first = ground && ground.querySelector && ground.querySelector('summary')
  if (!ground) {
    show('cover', null)
  } else if (first && first.matches && first.matches(':hover, :active, :focus')) {
    first.addEventListener('click', function (event) {
      event.preventDefault()
      take()
      start()
    })
  } else {
    take()
  }
})()
