@react.component
let make = (
  ~logoClass="",
  ~handleClick=?,
  ~logoVariant=CommonAuthTypes.IconWithText,
  ~logoHeight="h-6",
  ~iconUrl=None,
) => {

  let handleClickEvent = ev => {
    switch handleClick {
    | Some(fn) => fn(ev)
    | None => ()
    }
  }

  /* Nelabs brand. The upstream marks are built by path concatenation, so they
     could not be rebranded by text replacement; this is the one place that decides
     which mark the interface shows. */
  let iconImagePath = switch logoVariant {
  | Icon => `/assets/nelabs-favicon.svg`
  | Text => `/assets/nelabs-logo.svg`
  | IconWithText => `/assets/nelabs-logo.svg`
  | IconWithURL => `${iconUrl->Option.getOr("")}`
  }

  <div className={`${logoClass}`} onClick={handleClickEvent}>
    <img alt="image" src=iconImagePath className=logoHeight />
  </div>
}
