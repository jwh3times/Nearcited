### Fixed

- CI's end-to-end job no longer fails now and then at "Start the local Supabase stack" with
  `address already in use`. The stack's ports, 54330-54339, sat inside the runner's range for
  outgoing connections, so an image pull could be handed one, even one that had closed in the
  minute before. The job now reserves the block before the stack starts, and when the start fails
  it lists every socket on the block, in any state, so the log shows what held it.
