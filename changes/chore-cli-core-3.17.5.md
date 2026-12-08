### Fixed

- **embeddinggemma-gpu is the default search model.** After `models download embeddinggemma-gpu`, a store moves to it
  one part per sync, and files no longer adds vectors of the old model to a store that wcat already moved. From
  cli-core 3.17.4.
